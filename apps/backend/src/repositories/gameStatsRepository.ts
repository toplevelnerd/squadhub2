import type { Pool, PoolClient } from 'pg';
import { effectiveMetrics, validStatValue, type StatMetric } from '../domain/statMetrics.js';

export interface GameStatContext { gameId: string; teamId: string; clubId: string; seasonId: string; sportCode: string }
export interface StatValue { code: string; playerId: string | null; value: number | null }
type Connection = Pick<Pool, 'query'> | PoolClient;
async function settings(db: Connection, clubId: string, code: string) {
  const r = await db.query<StatMetric>(
    'SELECT code,label,scope,unit,enabled FROM club_stat_metrics WHERE club_id=$1 ORDER BY code', [clubId]);
  return effectiveMetrics(code, r.rows);
}
async function rows(db: Connection, context: GameStatContext) {
  return (await db.query<{ code: string; playerId: string | null; value: number }>(
    'SELECT metric_code AS code, player_id AS "playerId", value::float8 AS value ' +
    'FROM game_stat_values WHERE game_id=$1 AND team_id=$2 AND club_id=$3 ORDER BY player_id, metric_code',
    [context.gameId, context.teamId, context.clubId])).rows;
}
export function createGameStatsRepository(pool: Pool) {
  return {
    async clubSport(id: string) {
      return (await pool.query<{ code: string }>(
        'SELECT s.code FROM clubs c JOIN sport_types s ON s.id=c.sport_type_id WHERE c.id=$1', [id])).rows[0]?.code;
    },
    settings: (clubId: string, sportCode: string) => settings(pool, clubId, sportCode),
    async saveMetric(clubId: string, sportCode: string, metric: StatMetric) {
      const before = (await settings(pool, clubId, sportCode)).find((x) => x.code === metric.code);
      if (before && (before.scope !== metric.scope || before.unit !== metric.unit)) return false;
      return Boolean((await pool.query(`
        INSERT INTO club_stat_metrics (club_id,code,label,scope,unit,enabled) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (club_id,code) DO UPDATE SET label=EXCLUDED.label, enabled=EXCLUDED.enabled
          WHERE club_stat_metrics.scope=EXCLUDED.scope AND club_stat_metrics.unit=EXCLUDED.unit
        RETURNING code
      `, [clubId, metric.code, metric.label, metric.scope, metric.unit, metric.enabled])).rowCount);
    },
    async gameContext(gameId: string, teamId: string) {
      const r = await pool.query<GameStatContext>(`
        SELECT g.id AS "gameId", t.id AS "teamId", t.club_id AS "clubId",
          cs.season_id AS "seasonId", st.code AS "sportCode"
        FROM games g JOIN competition_seasons cs ON cs.id=g.competition_season_id
        JOIN teams t ON t.id=$2 AND t.id IN (g.home_team_id,g.away_team_id)
        JOIN clubs c ON c.id=t.club_id JOIN sport_types st ON st.id=c.sport_type_id
        WHERE g.id=$1
      `, [gameId, teamId]);
      return r.rows[0] ?? null;
    },
    async board(context: GameStatContext) {
      const [metrics, values, roster] = await Promise.all([
        settings(pool, context.clubId, context.sportCode), rows(pool, context),
        pool.query<{ id: string; firstName: string; lastName: string }>(`
          SELECT p.id,p.first_name AS "firstName",p.last_name AS "lastName" FROM players p WHERE p.id IN (
            SELECT m.player_id FROM player_team_memberships m WHERE m.team_id=$1 AND m.season_id=$2
            UNION SELECT v.player_id FROM game_stat_values v WHERE v.game_id=$3 AND v.team_id=$1 AND v.club_id=$4
          ) ORDER BY lower(p.last_name),lower(p.first_name),p.id
        `, [context.teamId, context.seasonId, context.gameId, context.clubId]),
      ]);
      return { metrics, values, players: roster.rows };
    },
    async save(context: GameStatContext, updates: StatValue[]) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const fixture = await db.query(
          'SELECT 1 FROM games g JOIN competition_seasons cs ON cs.id=g.competition_season_id ' +
          'JOIN teams t ON t.id=$2 AND t.id IN (g.home_team_id,g.away_team_id) ' +
          'WHERE g.id=$1 AND t.club_id=$3 AND cs.season_id=$4 FOR UPDATE OF g',
          [context.gameId, context.teamId, context.clubId, context.seasonId]);
        if (!fixture.rowCount) { await db.query('ROLLBACK'); return 'STAT_GAME_CHANGED'; }
        const metrics = new Map((await settings(db, context.clubId, context.sportCode)).map((x) => [x.code, x]));
        const allowed = await db.query<{ player_id: string }>(
          'SELECT player_id FROM player_team_memberships WHERE team_id=$1 AND season_id=$2 ' +
          'UNION SELECT player_id FROM game_stat_values WHERE game_id=$3 AND team_id=$1 AND club_id=$4 AND player_id IS NOT NULL',
          [context.teamId, context.seasonId, context.gameId, context.clubId]);
        const roster = new Set(allowed.rows.map((x) => x.player_id));
        const seen = new Set<string>();
        for (const item of updates) {
          const m = metrics.get(item.code);
          const key = (item.playerId ?? '') + ':' + item.code;
          if (!m?.enabled || (m.scope === 'player') !== (item.playerId !== null) ||
              (item.playerId !== null && !roster.has(item.playerId)) ||
              (item.value !== null && !validStatValue(m.unit, item.value)) || seen.has(key)) {
            await db.query('ROLLBACK'); return 'INVALID_GAME_STAT';
          }
          seen.add(key);
        }
        for (const item of updates) {
          if (item.value === null) {
            await db.query('DELETE FROM game_stat_values WHERE game_id=$1 AND team_id=$2 AND club_id=$3 ' +
              'AND player_id IS NOT DISTINCT FROM $4::uuid AND metric_code=$5',
            [context.gameId, context.teamId, context.clubId, item.playerId, item.code]);
          } else {
            const m = metrics.get(item.code)!;
            await db.query('INSERT INTO club_stat_metrics (club_id,code,label,scope,unit,enabled) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
              [context.clubId, m.code, m.label, m.scope, m.unit, m.enabled]);
            await db.query('INSERT INTO game_stat_values (game_id,team_id,club_id,player_id,metric_code,value) ' +
              'VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (game_id,team_id,player_id,metric_code) DO UPDATE SET value=EXCLUDED.value ' +
              'WHERE game_stat_values.club_id=EXCLUDED.club_id',
              [context.gameId, context.teamId, context.clubId, item.playerId, item.code, item.value]);
          }
        }
        await db.query('COMMIT');
        return null;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally { db.release(); }
    },
  };
}
