import type { Pool, QueryResultRow } from 'pg';
import { resolveTeamPresentation, type BrandingOverride } from '../domain/teamPresentation.js';

export interface Pagination {
  limit: number;
  offset: number;
}

export interface PublicClub {
  id: string;
  name: string;
  shortName: string | null;
  sportCode: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface PublicTeam {
  id: string;
  clubId: string;
  ageGroupId: string;
  ageGroupLabel: string;
  variantCode: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface Federation {
  id: string;
  code: string;
  name: string;
}

export interface ClubFederation extends Federation {
  validFrom: string;
  validTo: string | null;
}

export interface FederationAgeGroup {
  id: string;
  code: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
  genderCategory: 'open' | 'mixed' | 'female' | 'male';
  ruleId: string | null;
  ruleValidFrom: string | null;
  ruleValidTo: string | null;
}

export interface CatalogReader {
  ready(): Promise<void>;
  listClubs(page: Pagination): Promise<PublicClub[]>;
  getClub(id: string): Promise<PublicClub | null>;
  listTeams(clubId: string, page: Pagination): Promise<PublicTeam[]>;
  getTeam(id: string): Promise<PublicTeam | null>;
  listClubFederations(clubId: string, on: string): Promise<ClubFederation[]>;
  getFederation(id: string): Promise<Federation | null>;
  listFederationAgeGroups(federationId: string, on: string): Promise<FederationAgeGroup[]>;
}

interface ClubRow extends QueryResultRow {
  id: string;
  name: string;
  short_name: string | null;
  sport_code: string;
  logo_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
}

interface TeamRow extends QueryResultRow {
  id: string;
  club_id: string;
  age_group_id: string;
  age_group_label: string;
  variant_code: string;
  title_prefix: string | null;
  title_suffix: string | null;
  title_override: string | null;
  short_name_override: string | null;
  club_name: string;
  club_short_name: string | null;
  club_logo: string | null;
  club_primary_color: string | null;
  club_secondary_color: string | null;
  logo_mode: 'inherit' | 'override' | 'clear' | null;
  team_logo: string | null;
  primary_color_mode: 'inherit' | 'override' | 'clear' | null;
  team_primary_color: string | null;
  secondary_color_mode: 'inherit' | 'override' | 'clear' | null;
  team_secondary_color: string | null;
}

const CLUB_QUERY = `
  SELECT c.id, c.name, c.short_name, s.code AS sport_code,
    b.logo_url, b.primary_color, b.secondary_color
  FROM clubs c
  JOIN sport_types s ON s.id = c.sport_type_id
  LEFT JOIN club_branding b ON b.club_id = c.id
`;

const TEAM_QUERY = `
  SELECT t.id, t.club_id, t.age_group_id, a.label AS age_group_label,
    t.variant_code, t.title_prefix, t.title_suffix, t.title_override,
    t.short_name_override, c.name AS club_name, c.short_name AS club_short_name,
    cb.logo_url AS club_logo, cb.primary_color AS club_primary_color,
    cb.secondary_color AS club_secondary_color,
    tb.logo_mode, tb.logo_url AS team_logo,
    tb.primary_color_mode, tb.primary_color AS team_primary_color,
    tb.secondary_color_mode, tb.secondary_color AS team_secondary_color
  FROM teams t
  JOIN clubs c ON c.id = t.club_id
  JOIN age_groups a ON a.id = t.age_group_id
  LEFT JOIN club_branding cb ON cb.club_id = c.id
  LEFT JOIN team_branding_overrides tb ON tb.team_id = t.id
`;

function mapClub(row: ClubRow): PublicClub {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    sportCode: row.sport_code,
    logoUrl: row.logo_url,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color,
  };
}

function mapTeam(row: TeamRow): PublicTeam {
  const override: BrandingOverride | null = row.logo_mode
    ? {
        logoMode: row.logo_mode,
        logoUrl: row.team_logo,
        primaryColorMode: row.primary_color_mode ?? 'inherit',
        primaryColor: row.team_primary_color,
        secondaryColorMode: row.secondary_color_mode ?? 'inherit',
        secondaryColor: row.team_secondary_color,
      }
    : null;
  const view = resolveTeamPresentation(
    {
      name: row.club_name,
      shortName: row.club_short_name,
      branding: {
        logoUrl: row.club_logo,
        primaryColor: row.club_primary_color,
        secondaryColor: row.club_secondary_color,
      },
    },
    {
      ageGroupLabel: row.age_group_label,
      variantCode: row.variant_code,
      titlePrefix: row.title_prefix,
      titleSuffix: row.title_suffix,
      titleOverride: row.title_override,
      shortNameOverride: row.short_name_override,
    },
    override,
  );
  return {
    id: row.id,
    clubId: row.club_id,
    ageGroupId: row.age_group_id,
    ageGroupLabel: row.age_group_label,
    variantCode: row.variant_code,
    ...view,
  };
}

export function createCatalogRepository(pool: Pick<Pool, 'query'>): CatalogReader {
  return {
    async ready() {
      await pool.query('SELECT 1');
    },
    async listClubs({ limit, offset }) {
      const result = await pool.query<ClubRow>(
        `${CLUB_QUERY} ORDER BY c.name, c.id LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      return result.rows.map(mapClub);
    },
    async getClub(id) {
      const result = await pool.query<ClubRow>(`${CLUB_QUERY} WHERE c.id = $1`, [id]);
      return result.rows[0] ? mapClub(result.rows[0]) : null;
    },
    async listTeams(clubId, { limit, offset }) {
      const result = await pool.query<TeamRow>(
        `${TEAM_QUERY} WHERE t.club_id = $1 AND t.is_active = true
          ORDER BY a.label, t.variant_code, t.id LIMIT $2 OFFSET $3`,
        [clubId, limit, offset],
      );
      return result.rows.map(mapTeam);
    },
    async getTeam(id) {
      const result = await pool.query<TeamRow>(`${TEAM_QUERY} WHERE t.id = $1 AND t.is_active = true`, [id]);
      return result.rows[0] ? mapTeam(result.rows[0]) : null;
    },
    async listClubFederations(clubId, on) {
      const result = await pool.query<ClubFederation>(
        `SELECT f.id, f.code, f.name,
           to_char(m.valid_from, 'YYYY-MM-DD') AS "validFrom",
           to_char(m.valid_to, 'YYYY-MM-DD') AS "validTo"
         FROM club_federation_memberships m
         JOIN federations f ON f.id = m.federation_id
         WHERE m.club_id = $1 AND daterange(m.valid_from, m.valid_to, '[)') @> $2::date
         ORDER BY f.name, f.id`,
        [clubId, on],
      );
      return result.rows;
    },
    async getFederation(id) {
      const result = await pool.query<Federation>(
        'SELECT id, code, name FROM federations WHERE id = $1',
        [id],
      );
      return result.rows[0] ?? null;
    },
    async listFederationAgeGroups(federationId, on) {
      const result = await pool.query<FederationAgeGroup>(
        `SELECT a.id, a.code, COALESCE(r.label_override, a.label) AS label,
           COALESCE(r.min_age_override, a.min_age) AS "minAge",
           COALESCE(r.max_age_override, a.max_age) AS "maxAge",
           COALESCE(r.gender_category_override, a.gender_category) AS "genderCategory",
           r.id AS "ruleId",
           to_char(r.valid_from, 'YYYY-MM-DD') AS "ruleValidFrom",
           to_char(r.valid_to, 'YYYY-MM-DD') AS "ruleValidTo"
         FROM federations f
         JOIN age_groups a ON a.sport_type_id = f.sport_type_id
         LEFT JOIN federation_age_group_rules r
           ON r.federation_id = f.id
           AND r.age_group_id = a.id
           AND daterange(r.valid_from, r.valid_to, '[)') @> $2::date
         WHERE f.id = $1
         ORDER BY label, a.code`,
        [federationId, on],
      );
      return result.rows;
    },
  };
}
