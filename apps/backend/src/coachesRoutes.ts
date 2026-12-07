import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction } from './authorization/policy.js';
import { createCoachService } from './services/coachesService.js';

const uuid = z.uuid();
const coachInput = z.strictObject({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  portraitUrl: z.url().max(2000).nullable(),
  email: z.email().max(255).nullable(),
  phone: z.string().trim().max(80).nullable(),
  biography: z.string().trim().max(4000).nullable(),
  published: z.boolean(),
});
const roleInput = z.strictObject({
  teamId: uuid, seasonId: uuid, role: z.string().trim().min(1).max(80),
});
export function registerCoachRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  const service = createCoachService(pool, auth.memberships);
  app.get<{ Params: { clubId: string } }>('/api/v1/clubs/:clubId/coaches', async (request) => ({
    items: await service.listPublic(uuid.parse(request.params.clubId)),
  }));
  app.get<{ Params: { id: string } }>('/api/v1/coaches/:id/roles', async (request) => ({
    items: await service.listRoles(uuid.parse(request.params.id)),
  }));
  app.get<{ Params: { clubId: string } }>('/api/v1/admin/clubs/:clubId/coaches', async (request) => {
    const actor = await authenticateRequest(auth, request);
    return { items: await service.listPrivate(actor, uuid.parse(request.params.clubId)) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/coaches/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const coach = await service.getPrivate(actor, uuid.parse(request.params.id));
    return coach ?? reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const coach = await service.getPrivate(actor, id);
    if (!coach) return reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
    await requireAction(actor, 'club.read',
      { type: 'club', id: coach.clubId }, auth.memberships);
    return { items: await service.listRoles(id, false) };
  });
  app.post<{ Params: { clubId: string } }>('/api/v1/admin/clubs/:clubId/coaches', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    return reply.status(201).send(await service.create(
      actor, uuid.parse(request.params.clubId), coachInput.parse(request.body)));
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/coaches/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const result = await service.update(actor, uuid.parse(request.params.id),
      coachInput.parse(request.body));
    return result ?? reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { teamId, seasonId, role } = roleInput.parse(request.body);
    const saved = await service.addRole(actor, uuid.parse(request.params.id),
      teamId, seasonId, role);
    return saved ? reply.status(201).send({ teamId, seasonId, role }) :
      reply.status(400).send({ error: { code: 'COACH_TEAM_CLUB_MISMATCH' } });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { teamId, seasonId, role } = roleInput.parse(request.query);
    const deleted = await service.removeRole(actor, uuid.parse(request.params.id),
      teamId, seasonId, role);
    return deleted ? reply.status(204).send() :
      reply.status(404).send({ error: { code: 'COACH_ROLE_NOT_FOUND' } });
  });
}
