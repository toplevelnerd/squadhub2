import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { AuthorizationError, requireAction } from './authorization/policy.js';
import { createGamesRepository } from './repositories/gamesRepository.js';
import { registerOpponentRoutes } from './opponentRoutes.js';
import { createGameMutationService } from './services/gamesService.js';

const uuid = z.uuid();
const date = z.iso.date();
const datetime = z.iso.datetime({ offset: true });
const periodSchema = z.strictObject({
  number: z.number().int().min(1).max(50),
  kind: z.enum(['regular', 'overtime', 'set']),
  homeScore: z.number().int().nonnegative(),
  awayScore: z.number().int().nonnegative(),
});
const gameSchema = z.strictObject({
  competitionSeasonId: uuid,
  homeTeamId: uuid.nullable(),
  awayTeamId: uuid.nullable(),
  homeOpponentTeamId: uuid.optional(),
  awayOpponentTeamId: uuid.optional(),
  startsAt: datetime,
  venue: z.string().trim().max(500).nullable(),
  status: z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']),
  homeScore: z.number().int().nonnegative().nullable(),
  awayScore: z.number().int().nonnegative().nullable(),
  wentOvertime: z.boolean(),
  notes: z.string().trim().max(4000).nullable(),
  published: z.boolean(),
  periods: z.array(periodSchema).max(50),
}).refine((game) => Boolean(game.homeTeamId) !== Boolean(game.homeOpponentTeamId)
  && Boolean(game.awayTeamId) !== Boolean(game.awayOpponentTeamId)
  && Boolean(game.homeTeamId || game.awayTeamId)
  && game.homeTeamId !== game.awayTeamId, 'Exactly one team per side and at least one club team required');

const filters = z.strictObject({
  clubId: uuid.optional(),
  teamId: uuid.optional(),
  seasonId: uuid.optional(),
  competitionId: uuid.optional(),
  ageGroupId: uuid.optional(),
  homeAway: z.enum(['home', 'away']).optional(),
  status: z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']).optional(),
  from: datetime.optional(),
  to: datetime.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
}).refine((filter) => !filter.homeAway || filter.teamId,
  'homeAway filter requires teamId');

function response<T>(items: T[], limit: number, offset: number) {
  return { items, page: { limit, offset, nextOffset: items.length < limit ? null : offset + limit } };
}

const seasonInput = z.strictObject({
  sportTypeId: uuid,
  code: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(160),
  startsOn: date,
  endsOn: date,
  timezone: z.string().trim().min(1).max(80),
}).refine((s) => s.startsOn < s.endsOn, 'Season must have positive duration');

const phaseInput = z.strictObject({
  code: z.enum(['pre', 'regular', 'post']),
  startsOn: date,
  endsOn: date,
}).refine((p) => p.startsOn < p.endsOn, 'Phase must have positive duration');

const competitionInput = z.strictObject({
  sportTypeId: uuid, federationId: uuid.nullable(),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['league', 'cup', 'tournament', 'friendly']),
});

export function registerGamesRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  registerOpponentRoutes(app, pool, auth);
  const reader = createGamesRepository(pool);
  const service = createGameMutationService(pool, auth.memberships);

  app.get('/api/v1/seasons', async (request) => {
    const q = z.strictObject({
      sportCode: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
      asOf: date.optional(),
    }).parse(request.query);
    return { items: await reader.listSeasons(q.sportCode, q.asOf) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/seasons/:id/phases', async (request) => ({
    items: await reader.listPhases(uuid.parse(request.params.id)),
  }));
  app.get('/api/v1/competitions', async (request) => {
    const { seasonId } = z.strictObject({ seasonId: uuid.optional() }).parse(request.query);
    return { items: await reader.listCompetitions(seasonId) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/competition-seasons/:id/entries', async (request) => ({
    items: await reader.listEntries(uuid.parse(request.params.id)),
  }));
  app.get<{ Params: { id: string } }>(
    '/api/v1/admin/competition-seasons/:id/entries', async (request) => {
      const actor = await authenticateRequest(auth, request);
      const id = uuid.parse(request.params.id);
      const { clubId } = z.strictObject({ clubId: uuid }).parse(request.query);
      await requireAction(actor, 'club.read',
        { type: 'club', id: clubId }, auth.memberships);
      return { items: await reader.listEntries(id, false, clubId) };
    });
  app.get('/api/v1/games', async (request) => {
    const f = filters.parse(request.query);
    return response(await reader.listGames(f), f.limit, f.offset);
  });
  app.get<{ Params: { id: string } }>('/api/v1/games/:id', async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const game = await reader.getGame(id);
    if (!game) return reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
    return { ...game, periods: await reader.getPeriods(id) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/teams/:id/results/summary', async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const { seasonId } = z.strictObject({ seasonId: uuid.optional() }).parse(request.query);
    const visible = await pool.query(
      'SELECT 1 FROM teams t JOIN clubs c ON c.id=t.club_id ' +
      'WHERE t.id=$1 AND c.is_published AND t.is_active',
      [id],
    );
    if (!visible.rowCount) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return reader.getTeamStats(id, seasonId);
  });

  app.get('/api/v1/admin/games', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const f = filters.parse(request.query);
    if (!f.clubId && !actor.systemAdmin) throw new AuthorizationError(403, 'CLUB_SCOPE_REQUIRED');
    if (f.clubId) {
      await requireAction(actor, 'club.read',
        { type: 'club', id: f.clubId }, auth.memberships);
    }
    const scoped = actor.systemAdmin ? f : { ...f, organizerClubId: f.clubId };
    return response(await reader.listGames(scoped, false), f.limit, f.offset);
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/games/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const game = await reader.getGame(id, false);
    if (!game) return reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
    await requireAction(actor, 'game.read',
      { type: 'game', id, clubId: game.organizerClubId }, auth.memberships);
    return { ...game, periods: await reader.getPeriods(id) };
  });
  app.post('/api/v1/admin/games', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const game = await service.createGame(actor, gameSchema.parse(request.body));
    return reply.status(201).send(game);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/games/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const game = await service.updateGame(actor, uuid.parse(request.params.id),
      gameSchema.parse(request.body));
    return game ?? reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/admin/games/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const removed = await service.deleteGame(actor, uuid.parse(request.params.id));
    return removed ? reply.status(204).send() :
      reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
  });

  app.post('/api/v1/admin/seasons', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.createSeason(actor, seasonInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/seasons/:id/phases', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.addSeasonPhase(actor, uuid.parse(request.params.id),
      phaseInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  app.post('/api/v1/admin/competitions', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.createCompetition(actor, competitionInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/competitions/:id/seasons', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const input = z.strictObject({
      seasonId: uuid, name: z.string().trim().min(1).max(200).nullable(),
    }).parse(request.body);
    const id = await service.addCompetitionSeason(actor, uuid.parse(request.params.id), input);
    return reply.status(201).send({ id });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/competition-seasons/:id/entries', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { teamId } = z.strictObject({ teamId: uuid }).parse(request.body);
    const saved = await service.registerTeam(actor, uuid.parse(request.params.id), teamId);
    return saved ? reply.status(201).send({ teamId }) :
      reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
  });
}
