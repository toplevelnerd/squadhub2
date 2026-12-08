import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { AuthorizationError, requireAction } from './authorization/policy.js';
import { validCutoff } from './domain/ageCutoff.js';
import { createFederationRepository } from './repositories/federationRepository.js';

const sport = z.object({ sportTypeId: z.uuid() });
const season = z.object({ seasonId: z.uuid() });
const input = z.strictObject({
  name: z.string().trim().min(1).max(150), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,24}$/),
  month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31),
  yearBasis: z.enum(['season_start', 'season_end']),
}).refine((value) => validCutoff(value.month, value.day), { path: ['day'], message: 'Invalid recurring cutoff' });

export function registerFederationRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  const repository = createFederationRepository(pool);
  const systemAdmin = async (request: Parameters<typeof authenticateRequest>[1]) => {
    if (!(await authenticateRequest(auth, request)).systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
  };
  app.get('/api/v1/admin/federations', async (request) => {
    await systemAdmin(request);
    return { items: await repository.list(sport.parse(request.query).sportTypeId) };
  });
  app.post('/api/v1/admin/federations', async (request, reply) => {
    await systemAdmin(request);
    const federation = await repository.create(sport.parse(request.query).sportTypeId, input.parse(request.body));
    if (!federation) return reply.status(409).send({ error: { code: 'FEDERATION_NOT_CREATED' } });
    return reply.status(201).send(federation);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/federations/:id', async (request, reply) => {
    await systemAdmin(request);
    const federation = await repository.update(z.uuid().parse(request.params.id), input.parse(request.body));
    return federation ?? reply.status(404).send({ error: { code: 'FEDERATION_NOT_FOUND' } });
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id/roster-age-rules', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = z.uuid().parse(request.params.id);
    const { seasonId } = season.parse(request.query);
    const found = await pool.query<{ club_id: string }>('SELECT club_id FROM teams WHERE id=$1', [id]);
    const team = found.rows[0];
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    await requireAction(actor, 'team.read', { type: 'team', id, clubId: team.club_id }, auth.memberships);
    return { items: await repository.rosterRules(id, seasonId) };
  });
}
