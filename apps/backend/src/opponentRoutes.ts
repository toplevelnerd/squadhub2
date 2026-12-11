import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction, type Action } from './authorization/policy.js';
import { createOpponentService } from './services/opponentService.js';

import { mcpTool } from './mcp/tools.js';
import { imageReference } from './imageSchema.js';

const uuid = z.uuid();
const name = z.string().trim().min(1).max(200);
const createBody = z.strictObject({ name, logoUrl: imageReference(2048).optional() });
const updateBody = createBody.extend({ active: z.boolean() });
const createTeamBody = createBody.extend({ ageGroupId: uuid });
const updateTeamBody = updateBody.extend({ ageGroupId: uuid.nullable().optional() });
const base = '/api/v1/admin/clubs/:clubId/opponents';
const missing = { error: { code: 'OPPONENT_NOT_FOUND' } };

export function registerOpponentRoutes(app: FastifyInstance, pool: Pick<Pool, 'query'>, auth: AdminAuthentication) {
  const service = createOpponentService(pool);
  type Params = { clubId: string; opponentId?: string; teamId?: string };
  app.get<{ Params: Params }>(base, mcpTool(
    'list_opponents', 'List external opponents and their teams for an accessible club.',
  ), async (request) => {
    const clubId = uuid.parse(request.params.clubId);
    const actor = await authenticateRequest(auth, request);
    await requireAction(actor, 'opponent.read',
      { type: 'opponent', clubId, id: clubId }, auth.memberships);
    return { items: await service.list(clubId) };
  });
  for (const team of [false, true]) {
    const collection = team ? base + '/:opponentId/teams' : base;
    const item = team ? collection + '/:teamId' : base + '/:opponentId';
    const scope = async (request: Parameters<typeof authenticateRequest>[1] & { params: Params },
      action: Extract<Action, 'opponent.create' | 'opponent.update'>) => {
      const { clubId, opponentId, teamId } = request.params;
      const owner = uuid.parse(clubId);
      const id = action === 'opponent.create' ? null : uuid.parse(team ? teamId : opponentId);
      const actor = await authenticateRequest(auth, request);
      await requireAction(actor, action, { type: 'opponent', clubId: owner, id }, auth.memberships);
      return { owner, opponent: team ? uuid.parse(opponentId) : null, id };
    };
    app.post<{ Params: Params }>(collection,
      team ? mcpTool('create_opponent_team', 'Create an external opponent team with one official federation age group.', { body: createTeamBody })
        : mcpTool('create_opponent', 'Create an external opponent for a club.', { body: createBody }),
      async (request, reply) => {
        const { owner, opponent } = await scope(request, 'opponent.create');
        const input = (team ? createTeamBody : createBody).parse(request.body);
        const ageGroupId = 'ageGroupId' in input ? input.ageGroupId as string | null | undefined : undefined;
        const value = await service.create(owner, opponent, input.name, ageGroupId, input.logoUrl);
        return value ? reply.status(201).send(value) : reply.status(404).send(missing);
      });
    app.put<{ Params: Params }>(item,
      team ? mcpTool('update_opponent_team', 'Update an external opponent team, including its optional age group.', { body: updateTeamBody })
        : mcpTool('update_opponent', 'Update an external opponent.', { body: updateBody }),
      async (request, reply) => {
        const { owner, opponent, id } = await scope(request, 'opponent.update');
        const input = (team ? updateTeamBody : updateBody).parse(request.body);
        const value = id && await service.update(owner, opponent, id, input);
        return value || reply.status(404).send(missing);
      });
  }
}
