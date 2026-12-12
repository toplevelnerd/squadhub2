import type { Pool } from 'pg';
import { firstEligibleBirthDate, underAgeFromCode, type YearBasis } from '../domain/ageCutoff.js';

interface FederationRow {
  id: string;
  code: string;
  name: string;
  age_cutoff_month: number | null;
  age_cutoff_day: number | null;
  age_cutoff_year_basis: YearBasis | null;
}
function dto(row: FederationRow) {
  return {
    id: row.id, code: row.code, name: row.name,
    month: row.age_cutoff_month, day: row.age_cutoff_day, yearBasis: row.age_cutoff_year_basis,
  };
}
export interface FederationInput {
  code: string; name: string; month: number; day: number; yearBasis: YearBasis;
}
export function createFederationRepository(pool: Pick<Pool, 'query'>) {
  return {
    async list(sportTypeId: string) {
      const result = await pool.query<FederationRow>(
        'SELECT id, code, name, age_cutoff_month, age_cutoff_day, age_cutoff_year_basis ' +
        'FROM federations WHERE sport_type_id=$1 ORDER BY name, id', [sportTypeId]);
      return result.rows.map(dto);
    },
    async create(sportTypeId: string, input: FederationInput) {
      const result = await pool.query<FederationRow>(`
        INSERT INTO federations (sport_type_id, code, name, age_cutoff_month, age_cutoff_day, age_cutoff_year_basis)
        SELECT id, $2, $3, $4, $5, $6 FROM sport_types WHERE id=$1
        ON CONFLICT (sport_type_id,code) DO NOTHING
        RETURNING id, code, name, age_cutoff_month, age_cutoff_day, age_cutoff_year_basis
      `, [sportTypeId, input.code, input.name, input.month, input.day, input.yearBasis]);
      return result.rows[0] ? dto(result.rows[0]) : null;
    },
    async update(id: string, input: FederationInput) {
      const result = await pool.query<FederationRow>(`
        UPDATE federations SET name=$2, age_cutoff_month=$3, age_cutoff_day=$4, age_cutoff_year_basis=$5
        WHERE id=$1
        RETURNING id, code, name, age_cutoff_month, age_cutoff_day, age_cutoff_year_basis
      `, [id, input.name, input.month, input.day, input.yearBasis]);
      return result.rows[0] ? dto(result.rows[0]) : null;
    },
    async rosterRules(teamId: string, seasonId: string) {
      const result = await pool.query<FederationRow & {
        age_code: string; max_age: number | null; age_override: number | null; full_version: boolean;
        start_year: number; end_year: number;
      }>(`
        WITH context AS (
          SELECT t.id AS team_id, t.club_id, a.id AS age_group_id, a.code AS age_code,
            a.max_age, a.federation_id, a.sport_type_id, s.id AS season_id, s.starts_on, s.ends_on
          FROM teams t JOIN age_groups a ON a.id=t.age_group_id
          JOIN seasons s ON s.sport_type_id=a.sport_type_id
          WHERE t.id=$1 AND s.id=$2
        ), entered AS (
          SELECT DISTINCT c.federation_id
          FROM context x JOIN team_entries te ON te.team_id=x.team_id
          JOIN competition_seasons cs ON cs.id=te.competition_season_id AND cs.season_id=x.season_id
          JOIN competitions c ON c.id=cs.competition_id WHERE c.federation_id IS NOT NULL
        ), affiliated AS (
          SELECT DISTINCT m.federation_id FROM context x JOIN club_federation_memberships m
            ON m.club_id=x.club_id AND m.valid_from < x.ends_on
              AND (m.valid_to IS NULL OR m.valid_to > x.starts_on)
        )
        SELECT f.id, f.code, f.name, f.age_cutoff_month, f.age_cutoff_day, f.age_cutoff_year_basis,
          x.age_code, x.max_age, r.max_age_override AS age_override, r.active_override IS NOT NULL AS full_version,
          EXTRACT(YEAR FROM x.starts_on)::int AS start_year,
          EXTRACT(YEAR FROM x.ends_on - 1)::int AS end_year
        FROM context x JOIN federations f ON f.sport_type_id=x.sport_type_id
        LEFT JOIN federation_age_group_rules r ON r.federation_id=f.id AND r.age_group_id=x.age_group_id
          AND r.valid_from<=x.starts_on AND (r.valid_to IS NULL OR r.valid_to>x.starts_on)
        WHERE f.id=x.federation_id OR (x.federation_id IS NULL AND (f.id IN (SELECT federation_id FROM entered)
          OR (NOT EXISTS (SELECT 1 FROM entered) AND f.id IN (SELECT federation_id FROM affiliated))
          OR (NOT EXISTS (SELECT 1 FROM entered) AND NOT EXISTS (SELECT 1 FROM affiliated)
            AND f.age_cutoff_month IS NOT NULL)))
        ORDER BY f.name, f.id
      `, [teamId, seasonId]);
      return result.rows.map((row) => {
        const maxAge = row.full_version ? row.age_override : row.age_override ?? underAgeFromCode(row.age_code) ?? row.max_age;
        const year = row.age_cutoff_year_basis === 'season_end' ? row.end_year : row.start_year;
        return {
          id: row.id, name: row.name,
          firstEligibleBirthDate: maxAge && row.age_cutoff_month && row.age_cutoff_day
            ? firstEligibleBirthDate(year, row.age_cutoff_month, row.age_cutoff_day, maxAge) : null,
        };
      });
    },
  };
}
