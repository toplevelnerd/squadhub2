import { AgeGroupRuleError, type AgeGroupUsage } from '../domain/ageGroupRules.js';
import type { Pool, PoolClient } from 'pg';
import {
  requireAction,
  type Actor,
  type Action,
  type ClubMembership,
  type MembershipLookup,
  type Resource,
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

export interface AgeGroupInput {
  effectiveSeasonId?: string;
  isActive?: boolean;
  federationId?: string | null;
  code: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
  genderCategory: 'open' | 'mixed' | 'female' | 'male';
}

export interface AgeGroup extends AgeGroupInput {
  isActive: boolean;
  id: string;
  sportTypeId: string;
  federationId: string | null;
  federationName?: string | null;
}

export interface TeamInput {
  photo?: string | null;
  ageGroupId: string;
  teamName: string;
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
  variantCode: string;
  id: string;
  clubId: string;
}

export interface CatalogMutationService {
  listSportTypes(): Promise<{ id: string; code: string; label: string }[]>;
  listAgeGroups(sportTypeId: string, federationId?: string, includeInactive?: boolean, seasonId?: string): Promise<AgeGroup[]>;
  createAgeGroup(actor: Actor, sportTypeId: string, input: AgeGroupInput): Promise<AgeGroup>;
  updateAgeGroup(actor: Actor, id: string, input: AgeGroupInput): Promise<AgeGroup | null>;
  getAgeGroupUsage(actor: Actor, id: string): Promise<AgeGroupUsage | null>;
  deleteAgeGroup(actor: Actor, id: string): Promise<boolean>;
  listClubEditors(actor: Actor): Promise<string[]>;
  getTeamEditor(actor: Actor, teamId: string): Promise<TeamEditor | null>;
  createClub(actor: Actor, input: ClubInput & { sportTypeId: string }): Promise<PublicClub>;
  updateClub(actor: Actor, clubId: string, input: ClubInput): Promise<PublicClub | null>;
  setClubPublication(actor: Actor, clubId: string, published: boolean): Promise<PublicClub | null>;
  createTeam(actor: Actor, clubId: string, input: TeamInput): Promise<PublicTeam>;
  updateTeam(actor: Actor, teamId: string, input: TeamInput): Promise<PublicTeam | null>;
}

function roleLookup(client: Pick<Pool, 'query'>): MembershipLookup {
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
    resource: Resource,
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await requireAction(actor, action, resource, roleLookup(client));
      const value = await operation(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      const pg = error as { code?: string; constraint?: string };
      if (resource.type === 'age_group' && pg.code === '23505' && pg.constraint?.startsWith('age_groups_')) {
        throw new AgeGroupRuleError('AGE_GROUP_CODE_EXISTS');
      }
      if (action === 'age_group.delete' && pg.code === '23503') throw new AgeGroupRuleError('AGE_GROUP_IN_USE');
      throw error;
    } finally {
      client.release();
    }
  }

  async function audit(
    client: PoolClient,
    actor: Actor,
    action: string,
    resourceType: 'club' | 'team' | 'age_group',
    resourceId: string,
    clubId: string | null,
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

  async function effectiveStart(client: PoolClient, seasonId: string, sportTypeId: string): Promise<string> {
    const season = await client.query('SELECT starts_on::text AS start FROM seasons WHERE id=$1 AND sport_type_id=$2', [seasonId, sportTypeId]);
    if (!season.rowCount) throw new AgeGroupRuleError('AGE_GROUP_SEASON_REQUIRED');
    return season.rows[0].start;
  }

  async function requireOfficialGroup(client: PoolClient, ageGroupId: string) {
    const group = await client.query('SELECT id FROM age_groups a WHERE id=$1 AND federation_id IS NOT NULL AND EXISTS (SELECT 1 FROM effective_age_group(a.id,CURRENT_DATE) e WHERE e.is_active) FOR SHARE', [ageGroupId]);
    if (!group.rowCount) throw Object.assign(new Error('Choose an official federation age group'), { code: '23514' });
  }

  async function readAgeGroupUsage(client: PoolClient, id: string): Promise<AgeGroupUsage> {
    const { rows: [usage] } = await client.query<{ teams: number; opponentTeams: number; federationRules: number }>(`
      SELECT (SELECT count(*)::int FROM teams WHERE age_group_id=$1) AS teams,
        (SELECT count(*)::int FROM opponent_teams WHERE age_group_id=$1) AS "opponentTeams",
        (SELECT count(*)::int FROM federation_age_group_rules WHERE age_group_id=$1) AS "federationRules"
    `, [id]);
    return { ...usage, total: usage.teams + usage.opponentTeams + usage.federationRules };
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
    async listAgeGroups(sportTypeId, federationId, includeInactive = false, seasonId) {
      const result = await pool.query<AgeGroup>(
        `SELECT age_groups.id, age_groups.sport_type_id AS "sportTypeId", age_groups.federation_id AS "federationId", age_groups.is_active AS "isActive", age_groups.code, age_groups.label,
                age_groups.min_age AS "minAge", age_groups.max_age AS "maxAge", age_groups.gender_category AS "genderCategory",
                (SELECT name FROM federations WHERE id=age_groups.federation_id) AS "federationName"
         FROM age_groups base CROSS JOIN LATERAL effective_age_group(base.id,
           CASE WHEN $4::uuid IS NULL THEN CURRENT_DATE ELSE (SELECT starts_on FROM seasons WHERE id=$4 AND sport_type_id=$1) END) age_groups
         WHERE age_groups.sport_type_id = $1 AND ($2::uuid IS NULL OR age_groups.federation_id=$2) AND ($3::boolean OR age_groups.is_active)
         ORDER BY age_groups.is_active DESC, age_groups.federation_id NULLS FIRST, age_groups.label, age_groups.code`,
        [sportTypeId, federationId ?? null, includeInactive, seasonId ?? null],
      );
      return result.rows;
    },
    async createAgeGroup(actor, sportTypeId, input) {
      return transact(actor, 'age_group.create', { type: 'age_group', id: null }, async (client) => {
        if (!input.federationId) throw Object.assign(new Error('Federation required'), { code: '23514' });
        const result = await client.query<AgeGroup>(
          `INSERT INTO age_groups (sport_type_id, code, label, min_age, max_age, gender_category, federation_id, is_active, available_from)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, sport_type_id AS "sportTypeId", federation_id AS "federationId", is_active AS "isActive", code, label,
                     min_age AS "minAge", max_age AS "maxAge", gender_category AS "genderCategory"`,
          [sportTypeId, input.code, input.label, input.minAge, input.maxAge, input.genderCategory, input.federationId, input.isActive ?? true, input.effectiveSeasonId ? await effectiveStart(client, input.effectiveSeasonId, sportTypeId) : null],
        );
        const group = result.rows[0];
        await audit(client, actor, 'age_group.create', 'age_group', group.id, null, null, group);
        return group;
      });
    },
    async updateAgeGroup(actor, id, input) {
      return transact(actor, 'age_group.update', { type: 'age_group', id }, async (client) => {
        const previous = await client.query<AgeGroup>(
          `SELECT id, sport_type_id AS "sportTypeId", federation_id AS "federationId", is_active AS "isActive", code, label,
                  min_age AS "minAge", max_age AS "maxAge", gender_category AS "genderCategory"
           FROM age_groups WHERE id = $1 FOR UPDATE`, [id],
        );
        if (!previous.rows[0]) return null;
        if (input.federationId !== undefined && input.federationId !== previous.rows[0].federationId) {
          throw Object.assign(new Error('Age group federation is immutable'), { code: '23514' });
        }
        const base = previous.rows[0];
        if (input.effectiveSeasonId) {
          if (!base.federationId || input.code !== base.code) throw new AgeGroupRuleError('AGE_GROUP_CODE_IMMUTABLE');
          const start = await effectiveStart(client, input.effectiveSeasonId, base.sportTypeId);
          const period = await client.query(
            "SELECT valid_from::text,valid_to::text FROM federation_age_group_rules WHERE federation_id=$1 AND age_group_id=$2 " +
            "AND daterange(valid_from,valid_to,'[)') @> $3::date FOR UPDATE", [base.federationId,id,start]);
          const old = period.rows[0];
          const next = await client.query('SELECT min(valid_from)::text AS start FROM federation_age_group_rules ' +
            'WHERE federation_id=$1 AND age_group_id=$2 AND valid_from>$3', [base.federationId,id,start]);
          const effective = (await client.query('SELECT is_active FROM effective_age_group($1,$2)', [id,start])).rows[0];
          if (!effective) throw new AgeGroupRuleError('AGE_GROUP_SEASON_REQUIRED');
          const active = input.isActive ?? effective.is_active;
          if (old?.valid_from === start) {
            await client.query('UPDATE federation_age_group_rules SET label_override=$4,min_age_override=$5,max_age_override=$6,' +
              'gender_category_override=$7,active_override=$8 WHERE federation_id=$1 AND age_group_id=$2 AND valid_from=$3',
              [base.federationId,id,start,input.label,input.minAge,input.maxAge,input.genderCategory,active]);
          } else {
            if (old) await client.query('UPDATE federation_age_group_rules SET valid_to=$4 WHERE federation_id=$1 AND age_group_id=$2 AND valid_from=$3',
              [base.federationId,id,old.valid_from,start]);
            await client.query('INSERT INTO federation_age_group_rules(federation_id,age_group_id,valid_from,valid_to,label_override,' +
              'min_age_override,max_age_override,gender_category_override,active_override) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
              [base.federationId,id,start,old?.valid_to ?? next.rows[0].start,input.label,input.minAge,input.maxAge,input.genderCategory,active]);
          }
          const group = { ...base, ...input, isActive: active };
          await audit(client, actor, 'age_group.update', 'age_group', id, null, old ?? null, group);
          return group;
        }
        if (base.federationId && (input.label !== base.label || input.code !== base.code || input.minAge !== base.minAge ||
            input.maxAge !== base.maxAge || input.genderCategory !== base.genderCategory) && (await readAgeGroupUsage(client,id)).total) {
          throw new AgeGroupRuleError('AGE_GROUP_SEASON_REQUIRED');
        }
        const result = await client.query<AgeGroup>(
          `UPDATE age_groups SET code = $2, label = $3, min_age = $4, max_age = $5, gender_category = $6, is_active = COALESCE($7, is_active)
           WHERE id = $1
           RETURNING id, sport_type_id AS "sportTypeId", federation_id AS "federationId", is_active AS "isActive", code, label,
                     min_age AS "minAge", max_age AS "maxAge", gender_category AS "genderCategory"`,
          [id, input.code, input.label, input.minAge, input.maxAge, input.genderCategory, input.isActive ?? null],
        );
        const group = result.rows[0];
        await audit(client, actor, 'age_group.update', 'age_group', id, null, previous.rows[0], group);
        return group;
      });
    },
    async getAgeGroupUsage(actor, id) {
      return transact(actor, 'age_group.read', { type: 'age_group', id }, async (client) => {
        const found = await client.query('SELECT id FROM age_groups WHERE id=$1', [id]);
        return found.rowCount ? readAgeGroupUsage(client, id) : null;
      });
    },
    async deleteAgeGroup(actor, id) {
      return transact(actor, 'age_group.delete', { type: 'age_group', id }, async (client) => {
        const result = await client.query<AgeGroup>('SELECT id, code, label, federation_id AS "federationId", is_active AS "isActive" FROM age_groups WHERE id=$1 FOR UPDATE', [id]);
        if (!result.rows[0]) return false;
        const usage = await readAgeGroupUsage(client, id);
        if (usage.total) throw new AgeGroupRuleError('AGE_GROUP_IN_USE', usage);
        await client.query('DELETE FROM age_groups WHERE id=$1', [id]);
        await audit(client, actor, 'age_group.delete', 'age_group', id, null, result.rows[0], null);
        return true;
      });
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
        id: string; club_id: string; age_group_id: string; variant_code: string; photo_data: string | null;
        title_prefix: string | null; title_suffix: string | null;
        title_override: string | null; short_name_override: string | null;
        logo_mode: 'inherit' | 'override' | 'clear' | null; logo_url: string | null;
        primary_color_mode: 'inherit' | 'override' | 'clear' | null;
        primary_color: string | null;
        secondary_color_mode: 'inherit' | 'override' | 'clear' | null;
        secondary_color: string | null;
      }>(
        `SELECT t.id, t.club_id, t.age_group_id, t.variant_code, t.title_prefix,
          t.title_suffix, t.title_override, t.short_name_override, t.photo_data,
          tb.logo_mode, tb.logo_url, tb.primary_color_mode, tb.primary_color,
          tb.secondary_color_mode, tb.secondary_color
         FROM teams t LEFT JOIN team_branding_overrides tb ON tb.team_id = t.id
         WHERE t.id = $1`,
        [teamId],
      );
      const row = result.rows[0];
      if (!row) return null;
      await requireAction(actor, 'team.update', { type: 'team', id: teamId, clubId: row.club_id }, roleLookup(pool));
      return {
        id: row.id, clubId: row.club_id, photo: row.photo_data,
        ageGroupId: row.age_group_id,
        teamName: row.variant_code,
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
      const clubId = await transact(actor, 'club.create', { type: 'club', id: null }, async (client) => {
        const result = await client.query<{ id: string }>(
          'INSERT INTO clubs (sport_type_id, name, short_name) VALUES ($1, $2, $3) RETURNING id',
          [input.sportTypeId, input.name, input.shortName],
        );
        const id = result.rows[0].id;
        await setClubBranding(client, id, input);
        await audit(client, actor, 'club.create', 'club', id, id, null, input);
        await client.query(
          `INSERT INTO club_staff_memberships (club_id, user_id, role)
           VALUES ($1, $2, 'manager')`,
          [id, actor.id],
        );
        await audit(client, actor, 'club.membership.assign', 'club', id, id, null,
          { userId: actor.id, role: 'manager', source: 'club_creation' });
        return id;
      });
      const club = await publicCatalog.getClub(clubId);
      if (!club) throw new Error('Club missing after insert');
      return club;
    },
    async updateClub(actor, clubId, input) {
      const updated = await transact(actor, 'club.update', { type: 'club', id: clubId }, async (client) => {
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
    async setClubPublication(actor, clubId, published) {
      const found = await transact(actor, 'club.publish', { type: 'club', id: clubId }, async (client) => {
        const { rows: [club] } = await client.query<{ is_published: boolean }>(
          'SELECT is_published FROM clubs WHERE id = $1 FOR UPDATE', [clubId],
        );
        if (!club) return false;
        if (club.is_published === published) return true;
        await client.query(
          'UPDATE clubs SET is_published = $2, updated_at = now() WHERE id = $1',
          [clubId, published],
        );
        await audit(client, actor, 'club.publication.update', 'club', clubId, clubId,
          { published: club.is_published }, { published });
        return true;
      });
      return found ? publicCatalog.getClub(clubId) : null;
    },
    async createTeam(actor, clubId, input) {
      const teamId = await transact(actor, 'team.create', { type: 'team', id: null, clubId }, async (client) => {
        await requireOfficialGroup(client, input.ageGroupId);
        const result = await client.query<{ id: string }>(
          `INSERT INTO teams
            (club_id, age_group_id, variant_code, title_prefix, title_suffix,
             title_override, short_name_override, photo_data)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [clubId, input.ageGroupId, input.teamName, input.titlePrefix,
            input.titleSuffix, input.titleOverride, input.shortNameOverride, input.photo ?? null],
        );
        const id = result.rows[0].id;
        await setTeamBranding(client, id, input);
        await audit(client, actor, 'team.create', 'team', id, clubId, null, { ...input, photo: input.photo ? 'set' : null });
        return id;
      });
      const team = await publicCatalog.getTeam(teamId);
      if (!team) throw new Error('Team missing after insert');
      return team;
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
          await requireAction(actor, 'team.update', { type: 'team', id: teamId, clubId: previous.club_id }, roleLookup(client));
          if (input.ageGroupId !== previous.age_group_id) await requireOfficialGroup(client, input.ageGroupId);
          await client.query(
            `UPDATE teams SET age_group_id = $2, variant_code = $3, title_prefix = $4,
               title_suffix = $5, title_override = $6, short_name_override = $7,
               photo_data = CASE WHEN $8 THEN $9 ELSE photo_data END,
               updated_at = now() WHERE id = $1`,
            [teamId, input.ageGroupId, input.teamName, input.titlePrefix,
              input.titleSuffix, input.titleOverride, input.shortNameOverride, input.photo !== undefined, input.photo ?? null],
          );
          await setTeamBranding(client, teamId, input);
          await audit(client, actor, 'team.update', 'team', teamId, previous.club_id, previous, { ...input, photo: input.photo ? 'set' : input.photo });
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
