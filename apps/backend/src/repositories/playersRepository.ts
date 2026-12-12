import type { Pool } from 'pg';
import { playerAgeClass, type SeasonAgeClass } from '../domain/ageCutoff.js';
import { resolveTeamPresentation } from '../domain/teamPresentation.js';

export interface PlayerPublic {
  id: string;
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  biography: string | null;
  homeClubId: string;
}
export interface PlayerPrivate extends PlayerPublic {
  loanHomeClubId: string | null;
  birthDate: string | null;
  nationality: string | null;
  email: string | null;
  phone: string | null;
  published: boolean;
}

interface PlayerRow {
  id: string; first_name: string; last_name: string; portrait_url: string | null;
  biography: string | null; birth_date: string | null; nationality: string | null;
  email: string | null; phone: string | null; is_published: boolean;
  home_club_id: string;
  loan_home_opponent_id: string | null;
}
const PLAYER_FROM = [
  'FROM players p',
  'JOIN player_home_club_periods h ON h.player_id=p.id',
  '  AND h.valid_from<=CURRENT_DATE AND (h.valid_to IS NULL OR h.valid_to>CURRENT_DATE)',
  'JOIN clubs c ON c.id=h.club_id',
].join(' ');
const PLAYER_FIELDS = [
  'SELECT p.id, p.first_name, p.last_name, p.portrait_url, p.biography,',
  'p.birth_date::text, p.nationality, p.email, p.phone, p.is_published,',
  'h.club_id AS home_club_id, h.loan_home_opponent_id',
].join(' ');
function publicDto(r: PlayerRow): PlayerPublic {
  return {
    id: r.id, firstName: r.first_name, lastName: r.last_name,
    portraitUrl: r.portrait_url, biography: r.biography, homeClubId: r.home_club_id,
  };
}
function privateDto(r: PlayerRow): PlayerPrivate {
  return {
    ...publicDto(r), birthDate: r.birth_date, nationality: r.nationality,
    email: r.email, phone: r.phone, published: r.is_published,
    loanHomeClubId: r.loan_home_opponent_id,
  };
}

export function createPlayersRepository(pool: Pick<Pool, 'query'>) {
  return {
    async listPublic(homeClubId: string, limit: number, offset: number) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE h.club_id=$1 AND p.is_published AND c.is_published ' +
        'ORDER BY lower(p.last_name), lower(p.first_name), p.id LIMIT $2 OFFSET $3',
        [homeClubId, limit, offset],
      );
      return result.rows.map(publicDto);
    },
    async getPublic(id: string) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE p.id=$1 AND p.is_published AND c.is_published', [id],
      );
      return result.rows[0] ? publicDto(result.rows[0]) : null;
    },
    async listPrivate(homeClubId: string, limit: number, offset: number) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE h.club_id=$1 ' +
        'ORDER BY lower(p.last_name), lower(p.first_name), p.id LIMIT $2 OFFSET $3',
        [homeClubId, limit, offset],
      );
      if (!result.rows.length) return [];
      const rules = await pool.query<SeasonAgeClass>(`
        WITH season AS (
          SELECT s.* FROM seasons s JOIN clubs c ON c.sport_type_id=s.sport_type_id
          WHERE c.id=$1 AND (CURRENT_TIMESTAMP AT TIME ZONE s.timezone)::date >= s.starts_on
            AND (CURRENT_TIMESTAMP AT TIME ZONE s.timezone)::date < s.ends_on
          ORDER BY s.starts_on DESC,s.id LIMIT 1
        ), club_feds AS (
          SELECT m.federation_id AS id FROM club_federation_memberships m, season s
          WHERE m.club_id=$1 AND daterange(m.valid_from,m.valid_to,'[)') && daterange(s.starts_on,s.ends_on,'[)')
          UNION SELECT a.federation_id FROM teams t JOIN age_groups a ON a.id=t.age_group_id
          WHERE t.club_id=$1 AND t.is_active AND a.federation_id IS NOT NULL
        ), sport_feds AS (
          SELECT f.*, count(*) OVER () AS total FROM federations f JOIN season s ON s.sport_type_id=f.sport_type_id
        )
        SELECT f.id AS "federationId", g.code,g.label,g.min_age AS "minAge",g.max_age AS "maxAge",
          r.max_age_override AS "ageOverride",r.active_override IS NOT NULL AS "fullVersion",
          extract(year from CASE WHEN f.age_cutoff_year_basis='season_end' THEN s.ends_on-1 ELSE s.starts_on END)::int AS year,
          f.age_cutoff_month AS month,f.age_cutoff_day AS day
        FROM season s JOIN sport_feds f ON f.sport_type_id=s.sport_type_id
        JOIN age_groups a ON a.federation_id=f.id
        CROSS JOIN LATERAL effective_age_group(a.id,s.starts_on) g
        LEFT JOIN federation_age_group_rules r ON r.age_group_id=a.id AND r.federation_id=f.id
          AND daterange(r.valid_from,r.valid_to,'[)') @> s.starts_on
        WHERE g.is_active AND f.age_cutoff_month IS NOT NULL AND
          (f.id IN (SELECT id FROM club_feds) OR (f.total=1 AND NOT EXISTS (SELECT 1 FROM club_feds)))
      `, [homeClubId]);
      return result.rows.map(row => ({ ...privateDto(row), ageClass: playerAgeClass(row.birth_date, rules.rows) }));
    },
    async getPrivate(id: string) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM + ' WHERE p.id=$1', [id],
      );
      return result.rows[0] ? privateDto(result.rows[0]) : null;
    },
    async listHomeHistory(playerId: string) {
      const result = await pool.query<{
        club_id: string; name: string; valid_from: string; valid_to: string | null;
      }>(
        'SELECT h.club_id, c.name, h.valid_from::text, h.valid_to::text ' +
        'FROM player_home_club_periods h JOIN clubs c ON c.id=h.club_id ' +
        'WHERE h.player_id=$1 ORDER BY h.valid_from', [playerId],
      );
      return result.rows.map((r) => ({
        clubId: r.club_id, clubName: r.name, validFrom: r.valid_from, validTo: r.valid_to,
      }));
    },
    async listRoster(teamId: string, seasonId: string, publishedOnly: boolean) {
      const result = await pool.query<{
        player_id: string; first_name: string; last_name: string; portrait_url: string | null;
        jersey_number: number | null; position: string | null; is_primary: boolean;
        is_published: boolean;
      }>(
        'SELECT p.id AS player_id, p.first_name, p.last_name, p.portrait_url, ' +
        'm.jersey_number, m.position, m.is_primary, p.is_published ' +
        'FROM player_team_memberships m JOIN players p ON p.id=m.player_id ' +
        'JOIN teams t ON t.id=m.team_id JOIN clubs c ON c.id=t.club_id ' +
        'WHERE m.team_id=$1 AND m.season_id=$2 ' +
        (publishedOnly ? 'AND p.is_published AND c.is_published AND t.is_active ' : '') +
        'ORDER BY m.jersey_number NULLS LAST, lower(p.last_name), p.id',
        [teamId, seasonId],
      );
      return result.rows.map((r) => ({
        playerId: r.player_id, firstName: r.first_name, lastName: r.last_name,
        portraitUrl: r.portrait_url, jerseyNumber: r.jersey_number,
        position: r.position, primary: r.is_primary,
      }));
    },
    async listClubTeamHistory(clubId: string, filters: {
      seasonId?: string; query?: string; limit: number; offset: number;
    }) {
      const result = await pool.query<{
        player_id: string; first_name: string; last_name: string; season_id: string;
        season_label: string; team_id: string; age_group_label: string;
        club_name: string; team_name: string; title_prefix: string | null;
        title_suffix: string | null; title_override: string | null;
      }>(`
        SELECT m.player_id, p.first_name, p.last_name, m.season_id,
          s.label AS season_label, m.team_id, a.label AS age_group_label,
          c.name AS club_name, t.variant_code AS team_name, t.title_prefix,
          t.title_suffix, t.title_override
        FROM teams t
        JOIN clubs c ON c.id=t.club_id
        JOIN player_team_memberships m ON m.team_id=t.id
        JOIN players p ON p.id=m.player_id
        JOIN seasons s ON s.id=m.season_id
        CROSS JOIN LATERAL effective_age_group(t.age_group_id,s.starts_on) a
        WHERE t.club_id=$1 AND ($2::uuid IS NULL OR m.season_id=$2)
          AND ($3::text IS NULL OR strpos(lower(concat_ws(' ',p.first_name,p.last_name,
            p.last_name,p.first_name,c.name,a.label,t.variant_code,t.title_prefix,
            t.title_suffix,t.title_override)),lower($3)) > 0)
        ORDER BY s.starts_on DESC, s.id, lower(p.last_name), lower(p.first_name),
          p.id, a.label, lower(t.variant_code), t.id
        LIMIT $4 OFFSET $5`,
        [clubId, filters.seasonId ?? null, filters.query ?? null, filters.limit + 1, filters.offset],
      );
      return {
        items: result.rows.slice(0, filters.limit).map((r) => ({
          playerId: r.player_id, firstName: r.first_name, lastName: r.last_name,
          seasonId: r.season_id, seasonLabel: r.season_label, teamId: r.team_id,
          teamName: resolveTeamPresentation({
            name: r.club_name, shortName: null,
            branding: { logoUrl: null, primaryColor: null, secondaryColor: null },
          }, {
            teamName: r.team_name, ageGroupLabel: r.age_group_label,
            titlePrefix: r.title_prefix, titleSuffix: r.title_suffix,
            titleOverride: r.title_override, shortNameOverride: null,
          }).name,
        })),
        page: {
          limit: filters.limit, offset: filters.offset,
          nextOffset: result.rows.length > filters.limit ? filters.offset + filters.limit : null,
        },
      };
    },
    async listMembershipDetails(playerId: string, clubId: string) {
      const result = await pool.query<{
        team_id: string; season_id: string; season_label: string; club_name: string;
        age_group_label: string; team_name: string; title_prefix: string | null;
        title_suffix: string | null; title_override: string | null; is_primary: boolean; is_past: boolean;
      }>(`
        SELECT t.id AS team_id, s.id AS season_id, s.label AS season_label, c.name AS club_name,
          a.label AS age_group_label, t.variant_code AS team_name, t.title_prefix,
          t.title_suffix, t.title_override, m.is_primary,
          (CURRENT_TIMESTAMP AT TIME ZONE s.timezone)::date >= s.ends_on AS is_past
        FROM player_team_memberships m
        JOIN teams t ON t.id=m.team_id
        JOIN clubs c ON c.id=t.club_id
        JOIN seasons s ON s.id=m.season_id
        CROSS JOIN LATERAL effective_age_group(t.age_group_id,s.starts_on) a
        WHERE m.player_id=$1 AND t.club_id=$2
        ORDER BY s.starts_on DESC, s.id, m.is_primary DESC, c.name, a.label, t.variant_code, t.id
      `, [playerId, clubId]);
      return result.rows.map((row) => ({
        teamId: row.team_id, seasonId: row.season_id, seasonLabel: row.season_label,
        primary: row.is_primary, past: row.is_past,
        teamName: resolveTeamPresentation({
          name: row.club_name, shortName: null,
          branding: { logoUrl: null, primaryColor: null, secondaryColor: null },
        }, {
          teamName: row.team_name, ageGroupLabel: row.age_group_label,
          titlePrefix: row.title_prefix, titleSuffix: row.title_suffix,
          titleOverride: row.title_override, shortNameOverride: null,
        }).name,
      }));
    },
    async listMemberships(playerId: string) {
      const result = await pool.query<{
        season_id: string; team_id: string; club_id: string;
        jersey_number: number | null; position: string | null; is_primary: boolean;
      }>(
        'SELECT m.season_id, m.team_id, t.club_id, m.jersey_number, m.position, m.is_primary ' +
        'FROM player_team_memberships m JOIN teams t ON t.id=m.team_id ' +
        'WHERE m.player_id=$1 ORDER BY m.season_id, m.is_primary DESC, t.club_id',
        [playerId],
      );
      return result.rows.map((r) => ({
        seasonId: r.season_id, teamId: r.team_id, clubId: r.club_id,
        jerseyNumber: r.jersey_number, position: r.position, primary: r.is_primary,
      }));
    },
  };
}
