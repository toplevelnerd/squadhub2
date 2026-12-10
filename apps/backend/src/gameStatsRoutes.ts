import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction } from './authorization/policy.js';
import { mcpTool } from './mcp/tools.js';
import { createPlayerStatisticsRepository } from './repositories/playerStatisticsRepository.js';
import { createGameStatsRepository } from './repositories/gameStatsRepository.js';
import { statisticsQuery } from './statisticsQuery.js';

const code = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const metric = z.strictObject({
  code, label: z.string().trim().min(1).max(80), scope: z.enum(['player', 'team']),
  unit: z.enum(['count', 'minutes', 'percent', 'number']), enabled: z.boolean(),
});
const summary = z.strictObject({
  values: z.array(z.strictObject({
    code, playerId: z.uuid().nullable(), value: z.number().min(0).max(999999999).nullable(),
  })).min(1).max(500),
});
const team = z.strictObject({ teamId: z.uuid() });
const teamSeason = statisticsQuery.extend({ seasonId: z.uuid() });
export function registerGameStatsRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  const stats = createGameStatsRepository(pool);
  const playerStats = createPlayerStatisticsRepository(pool);
  function actor(r: FastifyRequest) { return authenticateRequest(auth, r); }
  app.get<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/stat-metrics', mcpTool(
    'list_club_stat_metrics', 'Read a club’s configured statistic fields and sport defaults.',
  ), async (request, reply) => {
    const principal = await actor(request);
    const id = z.uuid().parse(request.params.id);
    await requireAction(principal, 'club.read', { type: 'club', id }, auth.memberships);
    const sport = await stats.clubSport(id);
    if (!sport) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return { items: await stats.settings(id, sport) };
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/stat-metrics', mcpTool(
    'configure_club_stat_metric', 'Enable or label a statistic or add a custom one for a managed club.', { body: metric },
  ), async (request, reply) => {
    const principal = await actor(request);
    const id = z.uuid().parse(request.params.id);
    await requireAction(principal, 'club.update', { type: 'club', id }, auth.memberships);
    const sport = await stats.clubSport(id);
    if (!sport) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    if (!(await stats.saveMetric(id, sport, metric.parse(request.body)))) {
      return reply.status(409).send({ error: { code: 'STAT_METRIC_TYPE_IMMUTABLE' } });
    }
    return { items: await stats.settings(id, sport) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id/player-statistics', mcpTool(
    'get_team_player_statistics', 'Read player season statistics for an accessible team’s roster.', { query: teamSeason },
  ), async (request, reply) => {
    const principal = await actor(request);
    const id = z.uuid().parse(request.params.id);
    const { seasonId, ...scope } = teamSeason.parse(request.query);
    const context = (await pool.query<{ clubId: string; sportCode: string }>(
      'SELECT t.club_id AS "clubId", s.code AS "sportCode" FROM teams t JOIN clubs c ON c.id=t.club_id ' +
      'JOIN sport_types s ON s.id=c.sport_type_id WHERE t.id=$1', [id])).rows[0];
    if (!context) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    await requireAction(principal, 'team.read', { type: 'team', id, clubId: context.clubId }, auth.memberships);
    reply.header('Cache-Control', 'private, no-store');
    return playerStats.getTeamSummary(id, context.clubId, seasonId, context.sportCode, scope);
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/games/:id/statistics', mcpTool(
    'get_game_statistics', 'Read recorded statistics and candidates for your team at a game.', { query: team },
  ), async (request, reply) => {
    const principal = await actor(request);
    const id = z.uuid().parse(request.params.id);
    const context = await stats.gameContext(id, team.parse(request.query).teamId);
    if (!context) return reply.status(404).send({ error: { code: 'GAME_TEAM_NOT_FOUND' } });
    await requireAction(principal, 'game.read', { type: 'game', id, clubId: context.clubId }, auth.memberships);
    return stats.board(context);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/games/:id/statistics', mcpTool(
    'save_game_statistics', 'Record measurements on your team or players; send null to clear a measurement.', { query: team, body: summary },
  ), async (request, reply) => {
    const principal = await actor(request);
    const id = z.uuid().parse(request.params.id);
    const context = await stats.gameContext(id, team.parse(request.query).teamId);
    if (!context) return reply.status(404).send({ error: { code: 'GAME_TEAM_NOT_FOUND' } });
    await requireAction(principal, 'game.update', { type: 'game', id, clubId: context.clubId }, auth.memberships);
    const error = await stats.save(context, summary.parse(request.body).values);
    if (error) return reply.status(error === 'STAT_GAME_CHANGED' ? 409 : 400).send({ error: { code: error } });
    return stats.board(context);
  });
}
