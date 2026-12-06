import Fastify from 'fastify';
import { z, ZodError } from 'zod';
import { AuthorizationError } from './authorization/policy.js';
import type { AdminAuthentication } from './authorization/authService.js';
import { registerMaintenanceRoutes } from './maintenanceRoutes.js';
import type { CatalogMutationService } from './services/catalogMutationService.js';
import type { CatalogReader, Pagination } from './repositories/catalogRepository.js';

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const idSchema = z.uuid();
const asOfSchema = z.object({
  on: z.iso.date().refine((on) => !on.startsWith('0000-')),
});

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
}

export function createApp(catalog: CatalogReader, maintenance?: MaintenanceDependencies) {
  const app = Fastify({ logger: true });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'INVALID_INPUT', message: 'Invalid request parameters' },
      });
    }
    if (error instanceof AuthorizationError) {
      return reply.status(error.status).send({ error: { code: error.code } });
    }
    const pgCode = (error as { code?: string }).code;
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

  app.get('/api/v1/clubs', async (request) => {
    const page = pageSchema.parse(request.query);
    return pageResponse(await catalog.listClubs(page), page);
  });

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id', async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const club = await catalog.getClub(id);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id/teams', async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const page = pageSchema.parse(request.query);
    if (!(await catalog.getClub(id))) {
      return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    }
    return pageResponse(await catalog.listTeams(id, page), page);
  });

  app.get<{ Params: { id: string } }>('/api/v1/teams/:id', async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const team = await catalog.getTeam(id);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id/federations', async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const { on } = asOfSchema.parse(request.query);
    if (!(await catalog.getClub(id))) {
      return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    }
    return { items: await catalog.listClubFederations(id, on) };
  });

  app.get<{ Params: { id: string } }>('/api/v1/federations/:id/age-groups', async (request, reply) => {
    const id = idSchema.parse(request.params.id);
    const { on } = asOfSchema.parse(request.query);
    if (!(await catalog.getFederation(id))) {
      return reply.status(404).send({ error: { code: 'FEDERATION_NOT_FOUND' } });
    }
    return { items: await catalog.listFederationAgeGroups(id, on) };
  });

  if (maintenance) registerMaintenanceRoutes(app, maintenance.auth, maintenance.catalog);
  return app;
}
