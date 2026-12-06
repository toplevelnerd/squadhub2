import Fastify from 'fastify';
import { z, ZodError } from 'zod';
import type { CatalogReader, Pagination } from './repositories/catalogRepository.js';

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

export function createApp(catalog: CatalogReader) {
  const app = Fastify({ logger: true });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'INVALID_INPUT', message: 'Invalid request parameters' },
      });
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

  return app;
}
