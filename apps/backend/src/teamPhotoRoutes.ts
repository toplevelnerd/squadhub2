import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction } from './authorization/policy.js';
import { mcpTool } from './mcp/tools.js';
import { teamPhotoRepository } from './repositories/teamPhotoRepository.js';

import { teamPhotoData } from './imageSchema.js';

const ids = z.object({ clubId: z.uuid(), teamId: z.uuid() });
const upload = z.strictObject({ photo: teamPhotoData });
const missing = { error: { code: 'TEAM_NOT_FOUND' } };

export function registerTeamPhotoRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  for (const kind of ['team', 'opponent'] as const) {
    const collection = kind === 'team' ? 'teams' : 'opponent-teams';
    const resourceName = kind === 'team' ? 'team' : 'opponent_team';
    const path = '/api/v1/admin/clubs/:clubId/' + collection + '/:teamId/photo';
    const photos = teamPhotoRepository(pool, kind);
    async function authorize(request: FastifyRequest, action: 'read' | 'update') {
      const { clubId, teamId } = ids.parse(request.params);
      const actor = await authenticateRequest(auth, request);
      await requireAction(actor, `${kind}.${action}`, { type: kind, id: teamId, clubId }, auth.memberships);
      return { clubId, teamId };
    }
    app.get(path, mcpTool('get_' + resourceName + '_photo', 'Read the team group photo.'), async (request, reply) => {
      const { clubId, teamId } = await authorize(request, 'read');
      const record = await photos.get(clubId, teamId);
      return record ?? reply.status(404).send(missing);
    });
    app.put(path, mcpTool('set_' + resourceName + '_photo', 'Save the team group photo or clear it with null.', { body: upload }), async (request, reply) => {
      const { clubId, teamId } = await authorize(request, 'update');
      const { photo } = upload.parse(request.body);
      return await photos.set(clubId, teamId, photo) ? { saved: true } : reply.status(404).send(missing);
    });
  }
}
