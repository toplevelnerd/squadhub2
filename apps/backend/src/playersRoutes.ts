import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import { requireAction } from './authorization/policy.js';
import { createPlayersRepository } from './repositories/playersRepository.js';
import { createPlayerService } from './services/playersService.js';

const uuid = z.uuid();
const date = z.iso.date();
const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});
const playerDraft = z.strictObject({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  birthDate: date.nullable(),
  nationality: z.string().trim().max(100).nullable(),
  portraitUrl: z.url().max(2000).nullable(),
  email: z.email().max(255).nullable(),
  phone: z.string().trim().max(80).nullable(),
  biography: z.string().trim().max(4000).nullable(),
  published: z.boolean(),
});
const memberDraft = z.strictObject({
  playerId: uuid,
  seasonId: uuid,
  teamId: uuid,
  jerseyNumber: z.number().int().min(0).max(999).nullable(),
  position: z.string().trim().max(100).nullable(),
});
const fromClub = z.strictObject({ clubId: uuid });
const season = z.strictObject({ seasonId: uuid });
const historyPage = page.extend({
  seasonId: uuid.optional(),
  q: z.string().trim().max(120).optional(),
});
function response<T>(items: T[], limit: number, offset: number) {
  return { items, page: {
    limit, offset, nextOffset: items.length === limit ? offset + limit : null,
  } };
}
async function getTeamClub(pool: Pool, teamId: string) {
  const r = await pool.query<{ club_id: string }>(
    'SELECT club_id FROM teams WHERE id=$1', [teamId]);
  return r.rows[0]?.club_id ?? null;
}

export function registerPlayerRoutes(app: FastifyInstance, pool: Pool, auth: AdminAuthentication) {
  const reader = createPlayersRepository(pool);
  const service = createPlayerService(pool, auth.memberships);

  app.get<{ Params: { id: string } }>('/api/v1/clubs/:id/players', async (request) => {
    const clubId = uuid.parse(request.params.id);
    const p = page.parse(request.query);
    return response(await reader.listPublic(clubId, p.limit, p.offset), p.limit, p.offset);
  });
  app.get<{ Params: { id: string } }>('/api/v1/players/:id', async (request, reply) => {
    const player = await reader.getPublic(uuid.parse(request.params.id));
    return player ?? reply.status(404).send({ error: { code: 'PLAYER_NOT_FOUND' } });
  });
  app.get<{ Params: { id: string } }>('/api/v1/teams/:id/roster', async (request, reply) => {
    const teamId = uuid.parse(request.params.id);
    const { seasonId } = season.parse(request.query);
    const visible = await pool.query(
      'SELECT 1 FROM teams t JOIN clubs c ON c.id=t.club_id ' +
      'WHERE t.id=$1 AND t.is_active AND c.is_published', [teamId]);
    if (!visible.rowCount) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return { items: await reader.listRoster(teamId, seasonId, true) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/players', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const clubId = uuid.parse(request.params.id);
    const p = page.parse(request.query);
    await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
    return response(await reader.listPrivate(clubId, p.limit, p.offset), p.limit, p.offset);
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/player-team-history', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const clubId = uuid.parse(request.params.id);
    const filters = historyPage.parse(request.query);
    await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
    reply.header('Cache-Control', 'private, no-store');
    return reader.listClubTeamHistory(clubId, {
      limit: filters.limit, offset: filters.offset,
      ...(filters.seasonId ? { seasonId: filters.seasonId } : {}),
      ...(filters.q ? { query: filters.q } : {}),
    });
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/players/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const player = await reader.getPrivate(uuid.parse(request.params.id));
    if (!player) return reply.status(404).send({ error: { code: 'PLAYER_NOT_FOUND' } });
    await requireAction(actor, 'club.read',
      { type: 'club', id: player.homeClubId }, auth.memberships);
    return player;
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/players/:id/history', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const player = await reader.getPrivate(id);
    if (!player) return reply.status(404).send({ error: { code: 'PLAYER_NOT_FOUND' } });
    await requireAction(actor, 'club.read',
      { type: 'club', id: player.homeClubId }, auth.memberships);
    return { items: await reader.listHomeHistory(id) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/players/:id/memberships', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const player = await reader.getPrivate(id);
    if (!player) return reply.status(404).send({ error: { code: 'PLAYER_NOT_FOUND' } });
    await requireAction(actor, 'club.read',
      { type: 'club', id: player.homeClubId }, auth.memberships);
    return { items: await reader.listMemberships(id) };
  });
  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id/roster', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const teamId = uuid.parse(request.params.id);
    const { seasonId } = season.parse(request.query);
    const clubId = await getTeamClub(pool, teamId);
    if (!clubId) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    await requireAction(actor, 'team.read', { type: 'team', id: teamId, clubId }, auth.memberships);
    return { items: await reader.listRoster(teamId, seasonId, false) };
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/players', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const player = await service.createPlayer(actor, uuid.parse(request.params.id),
      playerDraft.parse(request.body));
    return reply.status(201).send(player);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/players/:id', async (request) => {
    const actor = await authenticateRequest(auth, request);
    return await service.updatePlayer(actor, uuid.parse(request.params.id),
      playerDraft.parse(request.body));
  });
  app.post('/api/v1/admin/roster/memberships', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    return reply.status(201).send(await service.assignOwnTeam(actor, memberDraft.parse(request.body)));
  });
  app.post('/api/v1/admin/roster/requests', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const requestId = await service.requestCrossClubMembership(actor, memberDraft.parse(request.body));
    return reply.status(201).send({ requestId });
  });
  app.get('/api/v1/admin/roster/requests', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const { clubId } = fromClub.parse(request.query);
    await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
    const records = await pool.query(
      'SELECT r.id, r.player_id AS "playerId", r.season_id AS "seasonId", ' +
      'r.team_id AS "teamId", r.requesting_club_id AS "requestingClubId", ' +
      'r.state, r.created_at AS "createdAt", p.first_name AS "firstName", ' +
      'p.last_name AS "lastName" FROM roster_membership_requests r ' +
      'JOIN players p ON p.id=r.player_id ' +
      'JOIN player_home_club_periods h ON h.player_id=p.id ' +
      'AND h.valid_from<=CURRENT_DATE AND (h.valid_to IS NULL OR h.valid_to>CURRENT_DATE) ' +
      'WHERE r.state=$2 AND (h.club_id=$1 OR r.requesting_club_id=$1) ' +
      'ORDER BY r.created_at DESC LIMIT 100', [clubId, 'pending']);
    return { items: records.rows };
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/roster/requests/:id/review', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const { approved } = z.strictObject({ approved: z.boolean() }).parse(request.body);
    return service.reviewCrossClubMembership(actor, uuid.parse(request.params.id), approved);
  });
  app.put<{ Params: { id: string } }>('/api/v1/admin/players/:id/primary-team', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const { seasonId, teamId } = z.strictObject({ seasonId: uuid, teamId: uuid }).parse(request.body);
    return service.changePrimaryTeam(actor, uuid.parse(request.params.id), seasonId, teamId);
  });
  app.delete<{ Params: { playerId: string; seasonId: string; teamId: string } }>(
    '/api/v1/admin/players/:playerId/seasons/:seasonId/teams/:teamId',
    async (request, reply) => {
      const actor = await authenticateRequest(auth, request);
      const p = z.strictObject({
        playerId: uuid, seasonId: uuid, teamId: uuid,
      }).parse(request.params);
      const { replacementTeamId } = z.strictObject({
        replacementTeamId: uuid.optional(),
      }).parse(request.query);
      const removed = await service.removeTeamMembership(actor, {
        ...p, replacementTeamId: replacementTeamId ?? null,
      });
      return removed ? reply.status(204).send() :
        reply.status(404).send({ error: { code: 'TEAM_MEMBERSHIP_NOT_FOUND' } });
    });
  app.post('/api/v1/admin/player-transfers', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const input = z.strictObject({
      playerId: uuid, nextClubId: uuid, effectiveFrom: date,
    }).parse(request.body);
    const requestId = await service.requestHomeTransfer(actor, input);
    return reply.status(201).send({ requestId });
  });
  app.get('/api/v1/admin/player-transfers', async (request) => {
    const actor = await authenticateRequest(auth, request);
    const { clubId } = fromClub.parse(request.query);
    await requireAction(actor, 'club.read', { type: 'club', id: clubId }, auth.memberships);
    const r = await pool.query(
      'SELECT id, player_id AS "playerId", previous_club_id AS "previousClubId", ' +
      'next_club_id AS "nextClubId", effective_from::text AS "effectiveFrom", ' +
      'state, previous_approved_by AS "previousApprovedBy", ' +
      'next_approved_by AS "nextApprovedBy" ' +
      'FROM player_home_club_transfer_requests ' +
      'WHERE state=$2 AND (previous_club_id=$1 OR next_club_id=$1) ' +
      'ORDER BY requested_at DESC LIMIT 100', [clubId, 'pending']);
    return { items: r.rows };
  });
  app.post<{ Params: { id: string } }>('/api/v1/admin/player-transfers/:id/review',
    async (request) => {
      const actor = await authenticateRequest(auth, request);
      const body = z.strictObject({
        actingClubId: uuid,
        approved: z.boolean(),
        overrideReason: z.string().trim().min(10).max(2000).optional(),
      }).parse(request.body);
      return service.reviewHomeTransfer(actor, uuid.parse(request.params.id),
        body.actingClubId, body.approved, body.overrideReason);
    });
}
