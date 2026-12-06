import type { Pool, PoolClient } from 'pg';
import {
  requireAction,
  type Actor,
  type Action,
  type ClubMembership,
  type MembershipLookup,
} from '../authorization/policy.js';
import type { PublicClub, PublicTeam } from '../repositories/catalogRepository.js';
import { createCatalogRepository } from '../repositories/catalogRepository.js';

export interface ClubInput {
  name: string;
  shortName: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface TeamInput {
  ageGroupId: string;
  variantCode: string;
  titlePrefix: string | null;
  titleSuffix: string | null;
  titleOverride: string | null;
  shortNameOverride: string | null;
  branding: {
    logoMode: 'inherit' | 'override' | 'clear';
    logoUrl: string | null;
    primaryColorMode: 'inherit' | 'override' | 'clear';
    primaryColor: string | null;
    secondaryColorMode: 'inherit' | 'override' | 'clear';
    secondaryColor: string | null;
  };
}

export interface TeamEditor extends TeamInput {
  id: string;
  clubId: string;
}

export interface CompetitionEntry {
  id: string;
  competitionSeasonId: string;
  teamId: string;
  seasonId: string;
}

export interface CatalogMutationService {
  listSportTypes(): Promise<{ id: string; code: string; label: string }[]>;
  listAgeGroups(sportTypeId: string): Promise<{ id: string; label: string; code: string }[]>;
  listClubEditors(actor: Actor): Promise<string[]>;
  getTeamEditor(actor: Actor, teamId: string): Promise<TeamEditor | null>;
  createClub(actor: Actor, input: ClubInput & { sportTypeId: string }): Promise<PublicClub>;
  updateClub(actor: Actor, clubId: string, input: ClubInput): Promise<PublicClub | null>;
  createTeam(actor: Actor, clubId: string, input: TeamInput): Promise<PublicTeam>;
  updateTeam(actor: Actor, teamId: string, input: TeamInput): Promise<PublicTeam | null>;
  createCompetitionEntry(
    actor: Actor,
    clubId: string,
    teamId: string,
    competitionSeasonId: string,
  ): Promise<CompetitionEntry | null>;
}

function roleLookup(client: PoolClient): MembershipLookup {
  return {
    async getMembership(userId, clubId): Promise<ClubMembership | null> {
      const result = await client.query<{ role: 'manager' | 'editor' }>(
        'SELECT role FROM club_staff_memberships WHERE user_id = $1 AND club_id = $2 AND is_active = true',
        [userId, clubId],
      );
      return result.rows[0] ? { clubId, role: result.rows[0].role } : null;
    },
  };
}

export function createCatalogMutationService(pool: Pool): CatalogMutationService {
  const publicCatalog = createCatalogRepository(pool);

  async function transact<T>(
    actor: Actor,
    action: Action,
    clubId: string | null,
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await requireAction(actor, action, clubId, roleLookup(client));
      const value = await operation(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function audit(
    client: PoolClient,
    actor: Actor,
    action: string,
    resourceType: 'club' | 'team' | 'competition_entry',
    resourceId: string,
    clubId: string,
    before: unknown,
    after: unknown,
  ) {
    await client.query(
      `INSERT INTO domain_audit_events
         (actor_user_id, club_id, resource_type, resource_id, action, before_value, after_value)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actor.id, clubId, resourceType, resourceId, action,
        before === null ? null : JSON.stringify(before),
        after === null ? null : JSON.stringify(after)],
    );
  }

  async function setClubBranding(client: PoolClient, id: string, input: ClubInput) {
    await client.query(
      `INSERT INTO club_branding (club_id, logo_url, primary_color, secondary_color)
         VALUES ($1, $2, $3, $4)
       ON CONFLICT (club_id) DO UPDATE
         SET logo_url = EXCLUDED.logo_url,
             primary_color = EXCLUDED.primary_color,
             secondary_color = EXCLUDED.secondary_color`,
      [id, input.logoUrl, input.primaryColor, input.secondaryColor],
    );
  }

  async function setTeamBranding(client: PoolClient, id: string, input: TeamInput) {
    const b = input.branding;
    await client.query(
      `INSERT INTO team_branding_overrides
        (team_id, logo_mode, logo_url, primary_color_mode, primary_color,
         secondary_color_mode, secondary_color)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (team_id) DO UPDATE
         SET logo_mode = EXCLUDED.logo_mode, logo_url = EXCLUDED.logo_url,
             primary_color_mode = EXCLUDED.primary_color_mode,
             primary_color = EXCLUDED.primary_color,
             secondary_color_mode = EXCLUDED.secondary_color_mode,
             secondary_color = EXCLUDED.secondary_color`,
      [id, b.logoMode, b.logoUrl, b.primaryColorMode, b.primaryColor,
        b.secondaryColorMode, b.secondaryColor],
    );
  }

  return {
    async listSportTypes() {
      const result = await pool.query<{ id: string; code: string; label: string }>(
        'SELECT id, code, label FROM sport_types ORDER BY label',
      );
      return result.rows;
    },
    async listAgeGroups(sportTypeId) {
      const result = await pool.query<{ id: string; code: string; label: string }>(
        'SELECT id, code, label FROM age_groups WHERE sport_type_id = $1 ORDER BY label, code',
        [sportTypeId],
      );
      return result.rows;
    },
    async listClubEditors(actor) {
      if (actor.systemAdmin) {
        const result = await pool.query<{ id: string }>('SELECT id FROM clubs ORDER BY name, id');
        return result.rows.map((row) => row.id);
      }
      const result = await pool.query<{ club_id: string }>(
        "SELECT club_id FROM club_staff_memberships WHERE user_id = $1 AND is_active = true",
        [actor.id],
      );
      return result.rows.map((row) => row.club_id);
    },
    async getTeamEditor(actor, teamId) {
      const result = await pool.query<{
        id: string; club_id: string; age_group_id: string; variant_code: string;
        title_prefix: string | null; title_suffix: string | null;
        title_override: string | null; short_name_override: string | null;
        logo_mode: 'inherit' | 'override' | 'clear' | null; logo_url: string | null;
        primary_color_mode: 'inherit' | 'override' | 'clear' | null;
        primary_color: string | null;
        secondary_color_mode: 'inherit' | 'override' | 'clear' | null;
        secondary_color: string | null;
      }>(
        `SELECT t.id, t.club_id, t.age_group_id, t.variant_code, t.title_prefix,
          t.title_suffix, t.title_override, t.short_name_override,
          tb.logo_mode, tb.logo_url, tb.primary_color_mode, tb.primary_color,
          tb.secondary_color_mode, tb.secondary_color
         FROM teams t LEFT JOIN team_branding_overrides tb ON tb.team_id = t.id
         WHERE t.id = $1`,
        [teamId],
      );
      const row = result.rows[0];
      if (!row) return null;
      await requireAction(actor, 'team.update', row.club_id, {
        async getMembership(userId, clubId) {
          const r = await pool.query<{ role: 'manager' | 'editor' }>(
            'SELECT role FROM club_staff_memberships WHERE user_id = $1 AND club_id = $2 AND is_active = true',
            [userId, clubId],
          );
          return r.rows[0] ? { clubId, role: r.rows[0].role } : null;
        },
      });
      return {
        id: row.id, clubId: row.club_id,
        ageGroupId: row.age_group_id,
        variantCode: row.variant_code,
        titlePrefix: row.title_prefix, titleSuffix: row.title_suffix,
        titleOverride: row.title_override, shortNameOverride: row.short_name_override,
        branding: {
          logoMode: row.logo_mode ?? 'inherit',
          logoUrl: row.logo_url,
          primaryColorMode: row.primary_color_mode ?? 'inherit',
          primaryColor: row.primary_color,
          secondaryColorMode: row.secondary_color_mode ?? 'inherit',
          secondaryColor: row.secondary_color,
        },
      };
    },
    async createClub(actor, input) {
      const clubId = await transact(actor, 'club.create', null, async (client) => {
        const result = await client.query<{ id: string }>(
          'INSERT INTO clubs (sport_type_id, name, short_name) VALUES ($1, $2, $3) RETURNING id',
          [input.sportTypeId, input.name, input.shortName],
        );
        const id = result.rows[0].id;
        await setClubBranding(client, id, input);
        await audit(client, actor, 'club.create', 'club', id, id, null, input);
        return id;
      });
      const club = await publicCatalog.getClub(clubId);
      if (!club) throw new Error('Club missing after insert');
      return club;
    },
    async updateClub(actor, clubId, input) {
      const updated = await transact(actor, 'club.update', clubId, async (client) => {
        const existing = await client.query(
          'SELECT id, name, short_name FROM clubs WHERE id = $1 FOR UPDATE',
          [clubId],
        );
        if (!existing.rows[0]) return false;
        await client.query(
          'UPDATE clubs SET name = $2, short_name = $3, updated_at = now() WHERE id = $1',
          [clubId, input.name, input.shortName],
        );
        await setClubBranding(client, clubId, input);
        await audit(client, actor, 'club.update', 'club', clubId, clubId, existing.rows[0], input);
        return true;
      });
      return updated ? publicCatalog.getClub(clubId) : null;
    },
    async createTeam(actor, clubId, input) {
      const teamId = await transact(actor, 'team.create', clubId, async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO teams
            (club_id, age_group_id, variant_code, title_prefix, title_suffix,
             title_override, short_name_override)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [clubId, input.ageGroupId, input.variantCode, input.titlePrefix,
            input.titleSuffix, input.titleOverride, input.shortNameOverride],
        );
        const id = result.rows[0].id;
        await setTeamBranding(client, id, input);
        await audit(client, actor, 'team.create', 'team', id, clubId, null, input);
        return id;
      });
      const team = await publicCatalog.getTeam(teamId);
      if (!team) throw new Error('Team missing after insert');
      return team;
    },
    async createCompetitionEntry(actor, clubId, teamId, competitionSeasonId) {
      return transact(actor, 'competition.entry.create', clubId, async (client) => {
        const { rows: [registration] } = await client.query<{ season_id: string; sport_type_id: string }>(
          `SELECT cs.season_id, c.sport_type_id
           FROM teams t
           JOIN clubs c ON c.id = t.club_id
           CROSS JOIN competition_seasons cs
           WHERE t.id = $1 AND t.club_id = $2 AND t.is_active AND cs.id = $3
           FOR SHARE OF t, cs`,
          [teamId, clubId, competitionSeasonId],
        );
        if (!registration) return null;

        const { season_id: seasonId, sport_type_id: sportTypeId } = registration;
        await client.query(
          `INSERT INTO team_seasons (team_id, season_id, club_id, sport_type_id)
           VALUES ($1, $2, $3, $4) ON CONFLICT (team_id, season_id) DO NOTHING`,
          [teamId, seasonId, clubId, sportTypeId],
        );
        const { rows: [entry] } = await client.query<CompetitionEntry>(
          `INSERT INTO competition_entries (competition_season_id, team_id, season_id, sport_type_id)
           VALUES ($1, $2, $3, $4)
           RETURNING id, competition_season_id AS "competitionSeasonId",
             team_id AS "teamId", season_id AS "seasonId"`,
          [competitionSeasonId, teamId, seasonId, sportTypeId],
        );
        await audit(client, actor, 'competition.entry.create', 'competition_entry', entry.id, clubId, null, entry);
        return entry;
      });
    },
    async updateTeam(actor, teamId, input) {
      const updated = await (async () => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const existing = await client.query<{
            id: string; club_id: string; age_group_id: string; variant_code: string;
          }>('SELECT id, club_id, age_group_id, variant_code FROM teams WHERE id = $1 FOR UPDATE', [teamId]);
          const previous = existing.rows[0];
          if (!previous) {
            await client.query('COMMIT');
            return false;
          }
          await requireAction(actor, 'team.update', previous.club_id, roleLookup(client));
          await client.query(
            `UPDATE teams SET age_group_id = $2, variant_code = $3, title_prefix = $4,
               title_suffix = $5, title_override = $6, short_name_override = $7,
               updated_at = now() WHERE id = $1`,
            [teamId, input.ageGroupId, input.variantCode, input.titlePrefix,
              input.titleSuffix, input.titleOverride, input.shortNameOverride],
          );
          await setTeamBranding(client, teamId, input);
          await audit(client, actor, 'team.update', 'team', teamId, previous.club_id, previous, input);
          await client.query('COMMIT');
          return true;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      })();
      return updated ? publicCatalog.getTeam(teamId) : null;
    },
  };
}
