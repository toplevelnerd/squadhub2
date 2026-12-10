import Fastify, { type FastifyRequest } from 'fastify';
import { AgeGroupRuleError } from './domain/ageGroupRules.js';
import { GameScoreError } from './domain/scoreRules.js';
import { RosterError } from './services/playersService.js';
import { z, ZodError } from 'zod';
import { AuthorizationError, getAllowedActions, requireAction } from './authorization/policy.js';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { registerGoogleRoutes, type GoogleLogin } from './authorization/googleRoutes.js';
import { registerMaintenanceRoutes } from './maintenanceRoutes.js';
import type { CatalogMutationService } from './services/catalogMutationService.js';
import type { CatalogReader, Pagination } from './repositories/catalogRepository.js';
import type { McpConnections } from './mcp/connections.js';
import { registerMcpAuthorization } from './mcp/oauth.js';
import { registerMcpTransport } from './mcp/transport.js';
import { mcpTool } from './mcp/tools.js';

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const idSchema = z.uuid();

function pageResponse<T>(items: T[], page: Pagination) {
  return {
    items,
    page: {
      limit: page.limit,
      offset: page.offset,
      nextOffset: items.length === page.limit ? page.offset + page.limit : null,
    },
  };
}

export interface MaintenanceDependencies {
  auth: AdminAuthentication;
  catalog: CatalogMutationService;
  reader: CatalogReader;
  google?: GoogleLogin;
  mcp?: McpConnections;
}

export function createApp(catalog: CatalogReader, maintenance?: MaintenanceDependencies) {
  const app = Fastify({
    logger: {
      serializers: {
        req(request: FastifyRequest) {
          return { method: request.method, url: request.url.split('?')[0] };
        },
      },
    },
  });

  app.addHook('onRequest', (request, reply, done) => {
    const path = request.url.split('?')[0];
    if (path === '/api/v1/me' || path.startsWith('/api/v1/admin/') || path.startsWith('/api/v1/auth/')) {
      reply.header('Cache-Control', 'no-store');
    }
    done();
  });
  if (maintenance?.mcp && maintenance.google) {
    const { sessions } = maintenance.google;
    registerMcpTransport(app, { origin: sessions.origin, resolve: maintenance.mcp.resolve });
    registerMcpAuthorization(app, sessions, maintenance.mcp);
  }
  registerGoogleRoutes(app, maintenance?.google, Boolean(maintenance?.mcp));

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'INVALID_INPUT', message: 'Invalid request parameters' },
      });
    }
    if (error instanceof AgeGroupRuleError) {
      return reply.status(409).send({ error: { code: error.code, ...(error.usage ? { usage: error.usage } : {}) } });
    }
    if (error instanceof RosterError) {
      const status = error.code.endsWith('_NOT_FOUND') ? 404 :
        error.code.includes('ALREADY_') || error.code.endsWith('_REQUIRED') ? 409 : 400;
      return reply.status(status).send({ error: { code: error.code } });
    }
    if (error instanceof GameScoreError) {
      return reply.status(400).send({ error: { code: 'INVALID_GAME_SCORE', message: error.message } });
    }
    if (error instanceof AuthorizationError) {
      return reply.status(error.status).send({ error: { code: error.code } });
    }
    const { code: pgCode, constraint } = error as { code?: string; constraint?: string };
    if (pgCode === '23505' && (constraint === 'teams_club_age_group_team_name_key' ||
        constraint === 'teams_club_id_age_group_id_variant_code_key')) {
      return reply.status(409).send({ error: { code: 'TEAM_NAME_EXISTS' } });
    }
    if (pgCode === '23505' || pgCode === '23P01') {
      return reply.status(409).send({ error: { code: 'CONFLICT' } });
    }
    if (pgCode === '23503' || pgCode === '23514') {
      return reply.status(400).send({ error: { code: 'INVALID_RELATION' } });
    }
    request.log.error(error);
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR' } });
  });

  app.get('/health/live', async () => ({ status: 'ok' }));

  app.get('/health/ready', async () => {
    await catalog.ready();
    return { status: 'ready' };
  });

  app.get('/api/v1/clubs', mcpTool(
    'list_clubs', 'List published clubs.', { query: pageSchema },
  ), async (request) => {
    const page = pageSchema.parse(request.query);
    return pageResponse(await catalog.listClubs(page), page);
  });

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id', mcpTool(
    'get_club', 'Read a published club by club UUID.',
  ), async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const club = await catalog.getClub(id);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id/teams', mcpTool(
    'list_club_teams', 'List active teams of a published club by club UUID.', { query: pageSchema },
  ), async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const page = pageSchema.parse(request.query);
    if (!(await catalog.getClub(id))) {
      return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    }
    return pageResponse(await catalog.listTeams(id, page), page);
  });

  app.get<{ Params: { id: string } }>('/api/v1/teams/:id', mcpTool(
    'get_team', 'Read a public team by team UUID.',
  ), async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const team = await catalog.getTeam(id);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });

  app.get<{ Params: { slug: string } }>('/api/v1/public/clubs/:slug', mcpTool(
    'get_club_by_slug', 'Read a published club by its public slug.',
  ), async (request, reply) => {
    const club = await catalog.getPublishedClub(request.params.slug);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.get<{ Params: { slug: string } }>('/api/v1/public/clubs/:slug/teams', mcpTool(
    'list_teams_by_club_slug', 'List active teams of a published club by its public slug.', { query: pageSchema },
  ), async (request, reply) => {
    const page = pageSchema.parse(request.query);
    const club = await catalog.getPublishedClub(request.params.slug);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return pageResponse(await catalog.listTeams(club.id, page), page);
  });

  if (maintenance) {
    const { auth, reader } = maintenance;
    registerMaintenanceRoutes(app, auth, maintenance.catalog);
    app.get<{ Params: { id: string } }>('/api/v1/admin/clubs/:id', mcpTool(
      'get_managed_club', 'Read a club and your allowed actions by club UUID, including unpublished clubs you can access.',
    ), async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const id = idSchema.parse(request.params.id);
      const actions = await getAllowedActions(actor, { type: 'club', id }, auth.memberships);
      if (!actions.includes('club.read')) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const club = await reader.getClub(id);
      if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
      const teamActions = await getAllowedActions(actor, { type: 'team', id: null, clubId: id }, auth.memberships);
      return { ...club, actions, teamActions };
    });
    app.get<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/teams', mcpTool(
      'list_managed_teams', 'List club teams and allowed actions by club UUID.', { query: pageSchema },
    ), async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const id = idSchema.parse(request.params.id);
      const page = pageSchema.parse(request.query);
      await requireAction(actor, 'club.read', { type: 'club', id }, auth.memberships);
      if (!(await reader.getClub(id))) {
        return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
      }
      const teams = await reader.listTeams(id, page);
      const clubMembership = await auth.memberships.getMembership(actor.id, id);
      const memberships = { async getMembership() { return clubMembership; } };
      const items = await Promise.all(teams.map(async (team) => ({
        ...team,
        actions: await getAllowedActions(actor, { type: 'team', id: team.id, clubId: id }, memberships),
      })));
      return pageResponse(items, page);
    });
  }
  return app;
}
