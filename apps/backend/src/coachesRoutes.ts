import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction } from './authorization/policy.js';
import { createCoachService } from './services/coachesService.js';
import { mcpTool } from './mcp/tools.js';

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
  app.get<{ Params: { clubId: string } }>('/api/v1/clubs/:clubId/coaches',
    mcpTool('list_public_coaches', 'List published coaches of a club.'),
    async (request) => ({
      items: await service.listPublic(uuid.parse(request.params.clubId)),
    }));
  app.get<{ Params: { id: string } }>('/api/v1/coaches/:id/roles',
    mcpTool('list_public_coach_roles', 'List public coaching roles by coach UUID.'),
    async (request) => ({
      items: await service.listRoles(uuid.parse(request.params.id)),
    }));
  app.get<{ Params: { clubId: string } }>('/api/v1/admin/clubs/:clubId/coaches',
    mcpTool('list_managed_coaches', 'List accessible coach records of a club.'),
    async (request) => {
      const actor = await authenticateRequest(auth, request);
      return { items: await service.listPrivate(actor, uuid.parse(request.params.clubId)) };
    });
  app.get<{ Params: { id: string } }>('/api/v1/admin/coaches/:id',
    mcpTool('get_managed_coach', 'Read an accessible coach record by coach UUID.'),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const coach = await service.getPrivate(actor, uuid.parse(request.params.id));
      return coach ?? reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
    });
  app.get<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles',
    mcpTool('list_managed_coach_roles', 'List accessible coaching roles by coach UUID.'),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const id = uuid.parse(request.params.id);
      const coach = await service.getPrivate(actor, id);
      if (!coach) return reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
      await requireAction(actor, 'club.read',
        { type: 'club', id: coach.clubId }, auth.memberships);
      return { items: await service.listRoles(id, false) };
    });
  app.post<{ Params: { clubId: string } }>('/api/v1/admin/clubs/:clubId/coaches',
    mcpTool('create_coach', 'Create a coach record for a club.', { body: coachInput }),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      return reply.status(201).send(await service.create(
        actor, uuid.parse(request.params.clubId), coachInput.parse(request.body)));
    });
  app.put<{ Params: { id: string } }>('/api/v1/admin/coaches/:id',
    mcpTool('update_coach', 'Update a coach by coach UUID.', { body: coachInput }),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const result = await service.update(actor, uuid.parse(request.params.id),
        coachInput.parse(request.body));
      return result ?? reply.status(404).send({ error: { code: 'COACH_NOT_FOUND' } });
    });
  app.post<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles',
    mcpTool('add_coach_role', 'Assign a coach to a role for a team and season by coach UUID.', { body: roleInput }),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const { teamId, seasonId, role } = roleInput.parse(request.body);
      const saved = await service.addRole(actor, uuid.parse(request.params.id),
        teamId, seasonId, role);
      return saved ? reply.status(201).send({ teamId, seasonId, role }) :
        reply.status(400).send({ error: { code: 'COACH_TEAM_CLUB_MISMATCH' } });
    });
  app.delete<{ Params: { id: string } }>('/api/v1/admin/coaches/:id/roles',
    mcpTool('remove_coach_role', 'Remove a coaching role from a team and season by coach UUID.', { query: roleInput }),
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const { teamId, seasonId, role } = roleInput.parse(request.query);
      const deleted = await service.removeRole(actor, uuid.parse(request.params.id),
        teamId, seasonId, role);
      return deleted ? reply.status(204).send() :
        reply.status(404).send({ error: { code: 'COACH_ROLE_NOT_FOUND' } });
    });
}
