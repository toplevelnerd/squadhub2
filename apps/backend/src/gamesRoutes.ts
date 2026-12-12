import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { AuthorizationError, requireAction } from './authorization/policy.js';
import { createGamesRepository } from './repositories/gamesRepository.js';
import { createGameStatsRepository } from './repositories/gameStatsRepository.js';
import { registerOpponentRoutes } from './opponentRoutes.js';
import { createGameMutationService } from './services/gamesService.js';
import { mcpTool } from './mcp/tools.js';
import { competitionPhaseInput, statisticsQuery } from './statisticsQuery.js';

const uuid = z.uuid();
const date = z.iso.date();
const datetime = z.iso.datetime({ offset: true });
const periodSchema = z.strictObject({
  number: z.number().int().min(1).max(50),
  kind: z.enum(['regular', 'overtime', 'set']),
  homeScore: z.number().int().nonnegative(),
  awayScore: z.number().int().nonnegative(),
});
const resultFormatSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('sum'), unit: z.enum(['half', 'third', 'quarter', 'period']),
    regularCount: z.number().int().min(1).max(50) }),
  z.strictObject({ mode: z.literal('sets_won'), setsToWin: z.number().int().min(1).max(12) }),
]);
const officialScoreSchema = z.strictObject({
  homeScore: z.number().int().nonnegative().max(2147483647),
  awayScore: z.number().int().nonnegative().max(2147483647),
});
const gameSchema = z.strictObject({
  competitionSeasonId: uuid,
  phaseId: uuid.nullable().optional(),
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
  resultFormat: resultFormatSchema.nullable().optional(),
  shootout: officialScoreSchema.nullable().optional(),
  ruling: z.strictObject({
    kind: z.enum(['forfeit', 'awarded', 'void', 'other']),
    winner: z.enum(['home', 'away', 'draw']).optional(),
    officialScore: officialScoreSchema.optional(),
  }).nullable().optional(),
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
const createCompetitionInput = competitionInput.extend({ clubId: uuid.optional() })
  .refine(c => !c.clubId || c.federationId, { path: ['federationId'], message: 'Select the federation for the club competition' });
const catalogFilter = z.object({ seasonId: uuid.optional(), clubId: uuid.optional(), federationId: uuid.optional() });
const competitionUpdateInput = competitionInput.omit({ sportTypeId: true });

const seasonsQuery = z.strictObject({
  sportCode: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
  asOf: date.optional(),
});
const seasonFilter = z.strictObject({ seasonId: uuid.optional() });
const resultsQuery = statisticsQuery.extend(seasonFilter.shape);
const clubQuery = z.strictObject({ clubId: uuid });
const competitionSeasonInput = z.strictObject({
  seasonId: uuid, name: z.string().trim().min(1).max(200).nullable(),
});
const competitionEntryInput = z.strictObject({ teamId: uuid });
const competitionParticipantInput = z.strictObject({
  clubId: uuid, teamId: uuid, kind: z.enum(['own', 'opponent']), selected: z.boolean(),
});

export function registerGamesRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  registerOpponentRoutes(app, pool, auth);
  const reader = createGamesRepository(pool);
  const stats = createGameStatsRepository(pool);
  const service = createGameMutationService(pool, auth.memberships);

  app.get('/api/v1/seasons', mcpTool(
    'list_seasons', 'List seasons, optionally by sport and date.', { query: seasonsQuery },
  ), async (request) => {
    const q = seasonsQuery.parse(request.query);
    return { items: await reader.listSeasons(q.sportCode, q.asOf) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/seasons/:id/phases', mcpTool(
    'list_season_phases', 'List the phases of a season by season UUID.',
  ), async (request) => ({
    items: await reader.listPhases(uuid.parse(request.params.id)),
  }));
  app.get('/api/v1/competitions', mcpTool(
    'list_competitions', 'List competitions, optionally filtered by season.', { query: catalogFilter },
  ), async (request, reply) => {
    const { seasonId, clubId, federationId } = catalogFilter.parse(request.query);
    if (clubId) {
      const actor = await authenticateRequest(auth, request);
      await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
      reply.header('Cache-Control', 'private, no-store');
    }
    return { items: await reader.listCompetitions(seasonId, clubId, federationId) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/competition-seasons/:id/entries', mcpTool(
    'list_competition_entries', 'List public team entries by competition-season UUID.',
  ), async (request) => ({
    items: await reader.listEntries(uuid.parse(request.params.id)),
  }));
  app.get<{ Params: { id: string } }>(
    '/api/v1/admin/competition-seasons/:id/entries',
    mcpTool('list_managed_competition_entries', 'List real team entries and private opponent entries for an accessible club and competition season.', { query: clubQuery }),
    async (request) => {
      const actor = await authenticateRequest(auth, request);
      const id = uuid.parse(request.params.id);
      const { clubId } = clubQuery.parse(request.query);
      await requireAction(actor, 'club.read',
        { type: 'club', id: clubId }, auth.memberships);
      const [items, opponentEntries] = await Promise.all([
        reader.listEntries(id, false, clubId), reader.listOpponentEntries(id, clubId),
      ]);
      return { items, opponentEntries };
    });
  app.get('/api/v1/games', mcpTool(
    'list_games', 'List public games and results with optional team, club, and season filters.', { query: filters },
  ), async (request) => {
    const f = filters.parse(request.query);
    return response(await reader.listGames(f), f.limit, f.offset);
  });
  app.get<{ Params: { id: string } }>('/api/v1/games/:id', mcpTool(
    'get_game', 'Read a public game and its score breakdown by game UUID.',
  ), async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const game = await reader.getGame(id);
    if (!game) return reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
    return { ...game, periods: await reader.getPeriods(id) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/teams/:id/results/summary', mcpTool(
    'get_team_results_summary', 'Read a public results summary by team UUID.', { query: resultsQuery },
  ), async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const { seasonId, ...scope } = resultsQuery.parse(request.query);
    const visible = await pool.query(
      'SELECT 1 FROM teams t JOIN clubs c ON c.id=t.club_id ' +
      'WHERE t.id=$1 AND c.is_published AND t.is_active',
      [id],
    );
    if (!visible.rowCount) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return reader.getTeamStats(id, seasonId, undefined, scope);
  });

  const teamDashboardQuery = resultsQuery.extend({ playerId: uuid.optional() })
    .refine((query) => !query.playerId || !!query.seasonId, { path: ['seasonId'], message: 'Player series requires a season' });
  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id/results/summary', mcpTool(
    'get_managed_team_results_summary',
    'Read a managed team’s scoring, form and optional roster-player points by game.',
    { query: teamDashboardQuery },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const { seasonId, playerId, ...scope } = teamDashboardQuery.parse(request.query);
    const team = (await pool.query<{ club_id: string; sport_code: string }>(
      'SELECT t.club_id, s.code AS sport_code FROM teams t JOIN clubs c ON c.id=t.club_id ' +
      'JOIN sport_types s ON s.id=c.sport_type_id WHERE t.id=$1', [id])).rows[0];
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    const clubId = team.club_id;
    await requireAction(actor, 'team.read', { type: 'team', id, clubId }, auth.memberships);
    reply.header('Cache-Control', 'private, no-store');
    const summary = await reader.getTeamStats(id, seasonId, clubId, scope);
    if (!playerId || !seasonId) return summary;
    const playerMetric = ['football', 'soccer', 'hockey', 'ice_hockey', 'ice-hockey', 'icehockey']
      .includes(team.sport_code.toLowerCase()) ? 'goals' : 'points';
    const [values, metrics] = await Promise.all([
      reader.getRosterPlayerMeasurements(id, clubId, seasonId, playerId, scope),
      stats.settings(clubId, team.sport_code),
    ]);
    if (!values) return reply.status(404).send({ error: { code: 'ROSTER_PLAYER_NOT_FOUND' } });
    const playerSeries = (summary.series ?? []).map((game) => {
      const measurements = values[game.gameId] ?? {};
      return { gameId: game.gameId, startsAt: game.startsAt, opponent: game.opponent,
        measurements, value: measurements[playerMetric] ?? null };
    });
    const recorded = new Set(playerSeries.flatMap((game) => Object.keys(game.measurements)));
    const playerMetrics = metrics.filter((metric) => metric.scope === 'player' && recorded.has(metric.code));
    return { ...summary, playerMetric, playerMetrics, playerSeries };
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id/statistics-options', mcpTool(
    'list_team_statistics_options', 'List seasons, registered competitions and phases for an accessible team.',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const team = (await pool.query<{ club_id: string }>(
      'SELECT club_id FROM teams WHERE id=$1', [id],
    )).rows[0];
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    await requireAction(actor, 'team.read', { type: 'team', id, clubId: team.club_id }, auth.memberships);
    reply.header('Cache-Control', 'private, no-store');
    return { items: await reader.listTeamStatisticsOptions(id) };
  });

  app.get('/api/v1/admin/games', mcpTool(
    'list_managed_games', 'List accessible games including unpublished games. Non-admin users must supply a club UUID.', { query: filters },
  ), async (request) => {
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
  app.get<{ Params: { id: string } }>('/api/v1/admin/games/:id', mcpTool(
    'get_managed_game', 'Read an accessible game and its score breakdown by game UUID.',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const game = await reader.getGame(id, false);
    if (!game) return reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
    await requireAction(actor, 'game.read',
      { type: 'game', id, clubId: game.organizerClubId }, auth.memberships);
    return { ...game, periods: await reader.getPeriods(id) };
  });
  app.post('/api/v1/admin/games', mcpTool(
    'create_game', 'Schedule a game or record a game result.', { body: gameSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const game = await service.createGame(actor, gameSchema.parse(request.body));
    return reply.status(201).send(game);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/games/:id', mcpTool(
    'update_game', 'Update a game, its score, or its publication by game UUID.', { body: gameSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const game = await service.updateGame(actor, uuid.parse(request.params.id),
      gameSchema.parse(request.body));
    return game ?? reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/admin/games/:id', mcpTool(
    'delete_game', 'Delete a game by game UUID.',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const removed = await service.deleteGame(actor, uuid.parse(request.params.id));
    return removed ? reply.status(204).send() :
      reply.status(404).send({ error: { code: 'GAME_NOT_FOUND' } });
  });

  app.post('/api/v1/admin/seasons', mcpTool(
    'create_season', 'Create a season for a sport.', { body: seasonInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.createSeason(actor, seasonInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/seasons/:id/phases', mcpTool(
    'create_season_phase', 'Add a phase to a season by season UUID.', { body: phaseInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.addSeasonPhase(actor, uuid.parse(request.params.id),
      phaseInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  const selectionBody = z.strictObject({ clubId: uuid, selected: z.boolean() });
  app.put<{ Params: { id: string } }>('/api/v1/admin/competitions/:id/selection', mcpTool(
    'select_club_competition', 'Select a competition for a club workspace.', { body: selectionBody },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { clubId, selected } = selectionBody.parse(request.body);
    const saved = await service.selectCompetition(actor, clubId, uuid.parse(request.params.id), selected);
    return saved ? { selected } : reply.status(404).send({ error: { code: 'COMPETITION_NOT_FOUND' } });
  });
  app.post('/api/v1/admin/competitions', mcpTool(
    'create_competition', 'Create a shared competition or a private club competition.', { body: createCompetitionInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = await service.createCompetition(actor, createCompetitionInput.parse(request.body));
    return reply.status(201).send({ id });
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/competitions/:id', mcpTool(
    'update_competition', 'Update a competition name, kind and federation (system administrator). Existing entries protect its federation.',
    { body: competitionUpdateInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const competition = await service.updateCompetition(actor, uuid.parse(request.params.id),
      competitionUpdateInput.parse(request.body));
    return competition ?? reply.status(404).send({ error: { code: 'COMPETITION_NOT_FOUND' } });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/competitions/:id/seasons', mcpTool(
    'create_competition_season', 'Add a season to a competition by competition UUID.', { body: competitionSeasonInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const input = competitionSeasonInput.parse(request.body);
    const id = await service.addCompetitionSeason(actor, uuid.parse(request.params.id), input);
    return reply.status(201).send({ id });
  });
  for (const { target, collection, tool, label } of [
    { target: 'edition', collection: 'competition-seasons', tool: 'competition_phase', label: 'competition season phase' },
    { target: 'competition', collection: 'competitions', tool: 'competition_phase_template', label: 'competition phase template' },
  ] as const) {
    const path = '/' + collection + '/:id/phases';
    const adminPath = '/api/v1/admin' + path;
    const phaseScope = z.object({ clubId: uuid.optional() });
    app.get<{ Params: { id: string } }>('/api/v1' + path, mcpTool(
      'list_' + tool + 's', 'List configured ' + label + ' records.', { query: phaseScope },
    ), async (request) => {
      const id = uuid.parse(request.params.id);
      const { clubId } = phaseScope.parse(request.query);
      if (clubId) {
        const actor = await authenticateRequest(auth, request);
        await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
      }
      const visible = await pool.query('SELECT 1 FROM competitions c ' +
        (target === 'edition' ? 'JOIN competition_seasons cs ON cs.competition_id=c.id WHERE cs.id=$1' : 'WHERE c.id=$1') +
        ' AND (c.owner_club_id IS NULL OR c.owner_club_id=$2)', [id, clubId ?? null]);
      return { items: visible.rowCount ? await reader.listCompetitionPhases(id, target) : [] };
    });
    app.post<{ Params: { id: string } }>(adminPath, mcpTool(
      'create_' + tool, 'Add a named ' + label + ' (system administrator).', { body: competitionPhaseInput },
    ), async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const phase = await service.createCompetitionPhase(actor, uuid.parse(request.params.id),
        competitionPhaseInput.parse(request.body), target);
      return reply.status(201).send(phase);
    });
    app.put<{ Params: { id: string; phaseId: string } }>(adminPath + '/:phaseId', mcpTool(
      'update_' + tool, 'Update a ' + label + ' name or type (system administrator).', { body: competitionPhaseInput },
    ), async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const phase = await service.updateCompetitionPhase(actor, uuid.parse(request.params.id),
        uuid.parse(request.params.phaseId), competitionPhaseInput.parse(request.body), target);
      return phase ?? reply.status(404).send({ error: { code: 'COMPETITION_PHASE_NOT_FOUND' } });
    });
    app.delete<{ Params: { id: string; phaseId: string } }>(adminPath + '/:phaseId', mcpTool(
      'delete_' + tool, 'Remove a ' + label + ' (system administrator).',
    ), async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      try {
        const removed = await service.deleteCompetitionPhase(actor, uuid.parse(request.params.id),
          uuid.parse(request.params.phaseId), target);
        return removed ? reply.status(204).send() :
          reply.status(404).send({ error: { code: 'COMPETITION_PHASE_NOT_FOUND' } });
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'game_competition_phase') {
          return reply.status(409).send({ error: { code: 'COMPETITION_PHASE_IN_USE' } });
        }
        throw error;
      }
    });
  }
  app.post<{ Params: { id: string } }>('/api/v1/admin/competition-seasons/:id/phases/from-template', mcpTool(
    'copy_competition_phase_templates', 'Copy missing competition phase templates into a competition season (system administrator).',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const added = await service.copyCompetitionPhaseTemplates(actor, uuid.parse(request.params.id));
    return added === null ? reply.status(404).send({ error: { code: 'COMPETITION_SEASON_NOT_FOUND' } }) : { added };
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/competition-seasons/:id/entries', mcpTool(
    'set_competition_participant', 'Add or remove an own team or a private opponent team in a competition season.', { body: competitionParticipantInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { clubId, teamId, kind, selected } = competitionParticipantInput.parse(request.body);
    try {
      const saved = await service.setCompetitionParticipant(actor, uuid.parse(request.params.id), clubId, teamId, kind, selected);
      return saved ? { teamId, kind, selected } :
        reply.status(404).send({ error: { code: 'COMPETITION_PARTICIPANT_NOT_AVAILABLE' } });
    } catch (error) {
      if (!selected && kind === 'own' && (error as { code?: string }).code === '23503') {
        return reply.status(409).send({ error: { code: 'COMPETITION_PARTICIPANT_IN_USE',
          message: 'A team with games in this competition cannot be removed.' } });
      }
      throw error;
    }
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/competition-seasons/:id/entries', mcpTool(
    'register_competition_team', 'Register a club team by competition-season UUID.', { body: competitionEntryInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { teamId } = competitionEntryInput.parse(request.body);
    const saved = await service.registerTeam(actor, uuid.parse(request.params.id), teamId);
    return saved ? reply.status(201).send({ teamId }) :
      reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
  });
}
