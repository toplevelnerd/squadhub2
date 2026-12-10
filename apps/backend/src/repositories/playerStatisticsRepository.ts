import type { Pool } from 'pg';
import { effectiveMetrics, type StatMetric } from '../domain/statMetrics.js';
import type { StatisticsScope } from '../statisticsQuery.js';
import { STATISTICS_COMPETITION_JOINS, statisticsConditions } from './statisticsScope.js';

interface Measurement {
  code: string;
  games: number;
  total: number | null;
  average: number;
}

export function createPlayerStatisticsRepository(db: Pick<Pool, 'query'>) {
  return {
    async getTeamSummary(teamId: string, clubId: string, seasonId: string, sportCode: string, scope: StatisticsScope = {}) {
      const args: unknown[] = [teamId, clubId, seasonId];
      const where = statisticsConditions(scope, args);
      const [settings, summary] = await Promise.all([
        db.query<StatMetric>('SELECT code,label,scope,unit,enabled FROM club_stat_metrics WHERE club_id=$1 ORDER BY code', [clubId]),
        db.query<Measurement & { playerId: string }>(`
          SELECT v.player_id AS "playerId", v.metric_code AS code, count(*)::int AS games,
            CASE WHEN m.unit IN ('count','minutes') THEN sum(v.value)::float8 ELSE NULL END AS total,
            avg(v.value)::float8 AS average
          FROM game_stat_values v
          JOIN club_stat_metrics m ON m.club_id=v.club_id AND m.code=v.metric_code AND m.scope='player'
          JOIN games g ON g.id=v.game_id AND g.status='completed' AND v.team_id IN (g.home_team_id,g.away_team_id)
          JOIN competition_seasons cs ON cs.id=g.competition_season_id AND cs.season_id=$3
          ${STATISTICS_COMPETITION_JOINS}
          JOIN player_team_memberships r ON r.team_id=v.team_id AND r.season_id=cs.season_id AND r.player_id=v.player_id
          WHERE v.team_id=$1 AND v.club_id=$2 AND ${where}
          GROUP BY v.player_id,v.metric_code,m.unit
          ORDER BY v.player_id,v.metric_code
        `, args),
      ]);
      const recorded = new Set(summary.rows.map((row) => row.code));
      const metrics = effectiveMetrics(sportCode, settings.rows)
        .filter((metric) => metric.scope === 'player' && (metric.enabled || recorded.has(metric.code)));
      return { metrics, values: summary.rows };
    },
    async getSummary(clubId: string, playerId: string, seasonId?: string, scope: StatisticsScope = {}) {
      const args: unknown[] = [clubId, playerId, seasonId ?? null];
      const where = statisticsConditions(scope, args);
      const [sport, settings, seasons, summary] = await Promise.all([
        db.query<{ code: string }>(
          'SELECT s.code FROM clubs c JOIN sport_types s ON s.id=c.sport_type_id WHERE c.id=$1',
          [clubId],
        ),
        db.query<StatMetric>(
          'SELECT code,label,scope,unit,enabled FROM club_stat_metrics WHERE club_id=$1 ORDER BY code',
          [clubId],
        ),
        db.query<{ id: string; label: string }>(`
          SELECT DISTINCT s.id,s.label,s.starts_on FROM game_stat_values v
          JOIN games g ON g.id=v.game_id AND g.status='completed'
          JOIN competition_seasons cs ON cs.id=g.competition_season_id
          JOIN seasons s ON s.id=cs.season_id
          WHERE v.club_id=$1 AND v.player_id=$2
          ORDER BY s.starts_on DESC,s.id
        `, [clubId, playerId]),
        db.query<Measurement>(`
          WITH per_game AS (
            SELECT v.game_id,v.metric_code AS code,m.unit,
              CASE WHEN m.unit IN ('count','minutes') THEN sum(v.value) ELSE avg(v.value) END AS value
            FROM game_stat_values v
            JOIN club_stat_metrics m ON m.club_id=v.club_id AND m.code=v.metric_code AND m.scope='player'
            JOIN games g ON g.id=v.game_id AND g.status='completed'
            JOIN competition_seasons cs ON cs.id=g.competition_season_id
            ${STATISTICS_COMPETITION_JOINS}
            WHERE v.club_id=$1 AND v.player_id=$2 AND ($3::uuid IS NULL OR cs.season_id=$3) AND ${where}
            GROUP BY v.game_id,v.metric_code,m.unit
          )
          SELECT code,count(*)::int AS games,
            CASE WHEN unit IN ('count','minutes') THEN sum(value)::float8 ELSE NULL END AS total,
            avg(value)::float8 AS average
          FROM per_game GROUP BY code,unit
        `, args),
      ]);
      const recorded = new Map(summary.rows.map((row) => [row.code, row]));
      const metrics = effectiveMetrics(sport.rows[0]?.code ?? '', settings.rows)
        .filter((metric) => metric.scope === 'player' && (metric.enabled || recorded.has(metric.code)))
        .map((metric) => ({
          ...metric,
          games: recorded.get(metric.code)?.games ?? 0,
          total: recorded.get(metric.code)?.total ?? null,
          average: recorded.get(metric.code)?.average ?? null,
        }));
      return { metrics, seasons: seasons.rows.map(({ id, label }) => ({ id, label })) };
    },
  };
}
