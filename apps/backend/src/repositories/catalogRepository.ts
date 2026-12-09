import type { Pool, QueryResultRow } from 'pg';
import { resolveTeamPresentation, type BrandingOverride } from '../domain/teamPresentation.js';

export interface Pagination {
  limit: number;
  offset: number;
}

export interface PublicClub {
  id: string;
  slug: string;
  published: boolean;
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
  federationId?: string | null;
  federationName?: string | null;
  teamName: string;
  variantCode: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface CatalogReader {
  ready(): Promise<void>;
  listClubs(page: Pagination): Promise<PublicClub[]>;
  getClub(id: string): Promise<PublicClub | null>;
  getPublishedClub(slug: string): Promise<PublicClub | null>;
  listTeams(clubId: string, page: Pagination): Promise<PublicTeam[]>;
  getTeam(id: string): Promise<PublicTeam | null>;
}

interface ClubRow extends QueryResultRow {
  id: string;
  slug: string;
  is_published: boolean;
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
  federation_id: string | null;
  federation_name: string | null;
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
  SELECT c.id, c.slug, c.is_published, c.name, c.short_name, s.code AS sport_code,
    b.logo_url, b.primary_color, b.secondary_color
  FROM clubs c
  JOIN sport_types s ON s.id = c.sport_type_id
  LEFT JOIN club_branding b ON b.club_id = c.id
`;

const TEAM_QUERY = `
  SELECT t.id, t.club_id, t.age_group_id, a.label AS age_group_label, a.federation_id, f.name AS federation_name,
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
  LEFT JOIN federations f ON f.id=a.federation_id
  LEFT JOIN club_branding cb ON cb.club_id = c.id
  LEFT JOIN team_branding_overrides tb ON tb.team_id = t.id
`;

function mapClub(row: ClubRow): PublicClub {
  return {
    id: row.id,
    slug: row.slug,
    published: row.is_published,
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
    federationId: row.federation_id, federationName: row.federation_name,
      teamName: row.variant_code,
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
    federationId: row.federation_id, federationName: row.federation_name,
    teamName: row.variant_code,
    variantCode: row.variant_code,
    ...view,
  };
}

export function createCatalogRepository(
  pool: Pick<Pool, 'query'>,
  publishedOnly = false,
): CatalogReader {
  const visibleClub = publishedOnly ? 'c.is_published' : 'TRUE';
  return {
    async ready() {
      await pool.query('SELECT 1');
    },
    async listClubs({ limit, offset }) {
      const result = await pool.query<ClubRow>(
        `${CLUB_QUERY} WHERE ${visibleClub} ORDER BY c.name, c.id LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      return result.rows.map(mapClub);
    },
    async getClub(id) {
      const result = await pool.query<ClubRow>(`${CLUB_QUERY} WHERE c.id = $1 AND ${visibleClub}`, [id]);
      return result.rows[0] ? mapClub(result.rows[0]) : null;
    },
    async getPublishedClub(slug) {
      const result = await pool.query<ClubRow>(
        `${CLUB_QUERY} WHERE c.slug = $1 AND c.is_published`, [slug],
      );
      return result.rows[0] ? mapClub(result.rows[0]) : null;
    },
    async listTeams(clubId, { limit, offset }) {
      const result = await pool.query<TeamRow>(
        `${TEAM_QUERY} WHERE t.club_id = $1 AND t.is_active = true AND ${visibleClub}
          ORDER BY a.label, lower(t.variant_code), t.id LIMIT $2 OFFSET $3`,
        [clubId, limit, offset],
      );
      return result.rows.map(mapTeam);
    },
    async getTeam(id) {
      const result = await pool.query<TeamRow>(`${TEAM_QUERY} WHERE t.id = $1 AND t.is_active = true AND ${visibleClub}`, [id]);
      return result.rows[0] ? mapTeam(result.rows[0]) : null;
    },
  };
}
