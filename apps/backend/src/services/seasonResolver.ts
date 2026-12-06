import type { Pool, QueryResultRow } from 'pg';

export interface ResolvedSeason {
  id: string;
  label: string;
  timeZone: string;
  localDate: string;
  phase: 'pre' | 'regular' | 'post' | null;
}

type SeasonRow = QueryResultRow & ResolvedSeason;

export async function resolveSeason(
  db: Pick<Pool, 'query'>,
  seasonId: string,
  at: Date,
): Promise<ResolvedSeason | null> {
  const result = await db.query<SeasonRow>(
    `
      SELECT s.id, s.label, s.time_zone AS "timeZone",
        to_char(d.local_date, 'YYYY-MM-DD') AS "localDate", p.phase
      FROM seasons s
      CROSS JOIN LATERAL (
        SELECT ($2::timestamptz AT TIME ZONE s.time_zone)::date AS local_date
      ) d
      LEFT JOIN season_phases p ON p.season_id = s.id AND p.period @> d.local_date
      WHERE s.id = $1
    `,
    [seasonId, at],
  );
  return result.rows[0] ?? null;
}
