import { createHash } from 'node:crypto';
import pg from 'pg';
import { createBrowserSessions, sessionCookieName } from '../authorization/browserSessions.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCatalogRepository } from '../repositories/catalogRepository.js';
import { createCatalogMutationService, type TeamInput } from '../services/catalogMutationService.js';
import { createApp } from '../app.js';
import type { Actor } from '../authorization/policy.js';
import { createAdminAuthentication, type AdminAuthentication } from '../authorization/authService.js';

import { registerFederationRoutes } from '../federationRoutes.js';
import { registerGameStatsRoutes } from '../gameStatsRoutes.js';
import { registerTeamPhotoRoutes } from '../teamPhotoRoutes.js';
import { registerGamesRoutes } from '../gamesRoutes.js';
import { registerPlayerRoutes } from '../playersRoutes.js';
import { registerCoachRoutes } from '../coachesRoutes.js';
import { mcpPath } from '../mcp/config.js';
import { createMcpConnections } from '../mcp/connections.js';

function authCatalog(pool: pg.Pool) {
  const { listClubRoles, memberships } = createAdminAuthentication(pool, null);
  return { listClubRoles, memberships };
}

let pool: pg.Pool;
let admin: Actor;
let manager: Actor;
let editor: Actor;
let outsider: Actor;
let clubId: string;
let teamId: string;
let ageGroupId: string;
let sportId: string;
let federationId: string;

const branding: TeamInput['branding'] = {
  logoMode: 'inherit',
  logoUrl: null,
  primaryColorMode: 'inherit',
  primaryColor: null,
  secondaryColorMode: 'inherit',
  secondaryColor: null,
};
const teamInput = (group: string, name: string): TeamInput => ({
  ageGroupId: group,
  teamName: name,
  titlePrefix: null,
  titleSuffix: null,
  titleOverride: null,
  shortNameOverride: null,
  branding,
});

async function createUser(systemAdmin: boolean) {
  const result = await pool.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
  const id = result.rows[0].id;
  if (systemAdmin) {
    await pool.query('INSERT INTO system_administrators (user_id) VALUES ($1)', [id]);
  }
  return { id, systemAdmin };
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const sport = await pool.query<{ id: string }>(
    "SELECT id FROM sport_types WHERE code = 'basketball'",
  );
  sportId = sport.rows[0].id;
  federationId = (await pool.query<{ id: string }>(
    "INSERT INTO federations(sport_type_id,code,name) VALUES ($1,$2,'Test Federation') RETURNING id",
    [sportId, crypto.randomUUID()])).rows[0].id;
  const group = await pool.query<{ id: string }>(
    `INSERT INTO age_groups (sport_type_id, code, label, federation_id)
      VALUES ($1, $2, 'U16', $3) RETURNING id`,
    [sportId, `test-${crypto.randomUUID()}`, federationId],
  );
  ageGroupId = group.rows[0].id;
  admin = await createUser(true);
  manager = await createUser(false);
  editor = await createUser(false);
  outsider = await createUser(false);
});

afterAll(async () => {
  if (!pool) return;
  if (clubId) {
    await pool.query('DELETE FROM domain_audit_events WHERE club_id = $1', [clubId]);
    await pool.query('DELETE FROM teams WHERE club_id = $1', [clubId]);
    await pool.query('DELETE FROM clubs WHERE id = $1', [clubId]);
  }
  if (ageGroupId) await pool.query('DELETE FROM age_groups WHERE id = $1', [ageGroupId]);
  if (federationId) await pool.query('DELETE FROM federations WHERE id=$1', [federationId]);
  for (const actor of [admin, manager, editor, outsider]) {
    if (actor) await pool.query('DELETE FROM app_users WHERE id = $1', [actor.id]);
  }
  await pool.end();
});

describe('secured catalog maintenance', () => {
  it('provisions a club only via system administrator and enforces club roles', async () => {
    const service = createCatalogMutationService(pool);
    const club = await service.createClub(admin, {
      sportTypeId: sportId, name: 'Pirates Test', shortName: 'PIR',
      logoUrl: null, primaryColor: '#223344', secondaryColor: null,
    });
    clubId = club.id;
    await expect(authCatalog(pool).listClubRoles(admin)).resolves.toEqual([
      { clubId, clubName: 'Pirates Test', logoUrl: null, role: 'manager' },
    ]);
    const assignment = await pool.query(
      `SELECT after_value FROM domain_audit_events
       WHERE club_id = $1 AND actor_user_id = $2 AND action = 'club.membership.assign'`,
      [clubId, admin.id],
    );
    expect(assignment.rows).toEqual([
      { after_value: { userId: admin.id, role: 'manager', source: 'club_creation' } },
    ]);

    await expect(service.updateClub(outsider, clubId, {
      name: 'Blocked', shortName: null, logoUrl: null,
      primaryColor: null, secondaryColor: null,
    })).rejects.toMatchObject({ status: 403 });

    await pool.query(
      "INSERT INTO club_staff_memberships (club_id,user_id,role) VALUES ($1,$2,'manager'), ($1,$3,'editor')",
      [clubId, manager.id, editor.id],
    );
    await expect(service.updateClub(editor, clubId, {
      name: 'Blocked', shortName: null, logoUrl: null,
      primaryColor: null, secondaryColor: null,
    })).rejects.toMatchObject({ code: 'ACCESS_DENIED' });

    const updated = await service.updateClub(manager, clubId, {
      name: 'Pirates New', shortName: 'PIR',
      logoUrl: 'https://example.test/new.svg',
      primaryColor: '#335577', secondaryColor: null,
    });
    expect(updated?.name).toBe('Pirates New');
  });

  it('creates teams with live inherited branding, editor-scoped updates and audits', async () => {
    const service = createCatalogMutationService(pool);
    const team = await service.createTeam(manager, clubId, teamInput(ageGroupId, 'A'));
    teamId = team.id;
    expect(team.name).toBe('Pirates New U16 A');
    expect(team.logoUrl).toBe('https://example.test/new.svg');

    await expect(service.createTeam(editor, clubId, teamInput(ageGroupId, 'B')))
      .rejects.toMatchObject({ status: 403 });

    const changed = await service.updateTeam(editor, teamId, {
      ...teamInput(ageGroupId, 'A'),
      titleOverride: 'Pirates Youngsters',
      branding: {
        ...branding,
        logoMode: 'clear',
        primaryColorMode: 'override',
        primaryColor: '#FF0000',
      },
    });
    expect(changed?.name).toBe('Pirates Youngsters');
    expect(changed?.logoUrl).toBeNull();
    expect(changed?.primaryColor).toBe('#FF0000');

    const audit = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM domain_audit_events WHERE club_id = $1",
      [clubId],
    );
    expect(Number(audit.rows[0].count)).toBeGreaterThanOrEqual(4);
  });

  it('checks bearer identity and resource permissions on HTTP writes', async () => {
    const catalog = createCatalogMutationService(pool);
    const auth: AdminAuthentication = {
      async authenticate(header) {
        if (header === 'Bearer admin') return admin;
        if (header === 'Bearer manager') return manager;
        if (header === 'Bearer editor') return editor;
        if (header === 'Bearer outsider') return outsider;
        throw new Error('UNAUTHENTICATED');
      },
      ...authCatalog(pool),
    };
    const app = createApp(createCatalogRepository(pool, true), {
      auth, catalog, reader: createCatalogRepository(pool),
    });
    registerTeamPhotoRoutes(app, pool, auth);
    registerGamesRoutes(app, pool, auth);
    registerPlayerRoutes(app, pool, auth);
    try {
      const url = `/api/v1/admin/clubs/${clubId}`;
      const body = {
        name: 'Pirates 2026', shortName: 'PIR', logoUrl: 'data:image/webp;base64,' + 'AAAA'.repeat(700),
        primaryColor: '#0000FF', secondaryColor: null,
      };
      const unauthorized = await app.inject({
        method: 'PUT', url, headers: { authorization: 'Bearer outsider' }, payload: body,
      });
      expect(unauthorized.statusCode).toBe(403);
      const accepted = await app.inject({
        method: 'PUT', url, headers: { authorization: 'Bearer manager' }, payload: body,
      });
      expect(accepted.statusCode).toBe(200);
      expect(accepted.json()).toMatchObject({ name: body.name, logoUrl: body.logoUrl });
      const invalid = await app.inject({
        method: 'PUT', url, headers: { authorization: 'Bearer manager' }, payload: { ...body, name: '' },
      });
      expect(invalid.statusCode).toBe(400);

      const headers = { authorization: 'Bearer manager' };
      const opponentUrl = url + '/opponents';
      const opponent = await app.inject({ method: 'POST', url: opponentUrl, headers,
        payload: { name: 'Visitors', logoUrl: body.logoUrl } });
      expect(opponent.statusCode).toBe(201);
      const opponentId = opponent.json().id;
      let opponentTeamId: string | undefined;
      try {
        const opponentItem = opponentUrl + '/' + opponentId;
        const createdTeam = await app.inject({ method: 'POST', url: opponentItem + '/teams', headers,
          payload: { name: 'Visitors U16', ageGroupId, logoUrl: body.logoUrl } });
        expect(createdTeam.statusCode).toBe(201);
        opponentTeamId = createdTeam.json().id;
        const photo = 'data:image/webp;base64,UklGRg==';
        for (const photoUrl of [url + '/teams/' + teamId + '/photo', url + '/opponent-teams/' + opponentTeamId + '/photo']) {
          const read = () => app.inject({ url: photoUrl, headers });
          const write = (value: string | null) => app.inject({ method: 'PUT', url: photoUrl, headers, payload: { photo: value } });
          expect((await read()).json()).toEqual({ photo: null });
          expect((await app.inject({ method: 'PUT', url: photoUrl, headers: { authorization: 'Bearer outsider' },
            payload: { photo } })).statusCode).toBe(403);
          expect((await write(photo)).statusCode).toBe(200);
          expect((await read()).json()).toEqual({ photo });
          expect((await write(null)).statusCode).toBe(200);
          expect((await read()).json()).toEqual({ photo: null });
        }
        const legacyUpdate = await app.inject({ method: 'PUT', url: opponentItem, headers,
          payload: { name: 'Renamed visitors', active: true } });
        expect(legacyUpdate.json()).toMatchObject({ logoUrl: body.logoUrl });
        const list = await app.inject({ url: opponentUrl, headers });
        expect(list.json().items).toMatchObject([
          { logoUrl: body.logoUrl, teams: [{ id: opponentTeamId, logoUrl: body.logoUrl }] },
        ]);
      } finally {
        if (opponentTeamId) await pool.query('DELETE FROM opponent_teams WHERE id=$1', [opponentTeamId]);
        await pool.query('DELETE FROM opponent_clubs WHERE id=$1', [opponentId]);
      }

      const playerDraft = {
        firstName: 'Sam', lastName: 'Photo', birthDate: null, nationality: null, email: null,
        portraitUrl: body.logoUrl, phone: null, biography: null, published: false,
      };
      const player = await app.inject({ method: 'POST', url: url + '/players', headers, payload: playerDraft });
      expect(player.statusCode).toBe(201);
      const playerId = player.json().id;
      try {
        const privateProfile = await app.inject({ url: '/api/v1/admin/players/' + playerId, headers });
        expect(privateProfile.json()).toMatchObject({ portraitUrl: body.logoUrl });
        expect((await app.inject('/api/v1/players/' + playerId)).statusCode).toBe(404);
        const playerUrl = '/api/v1/admin/players/' + playerId;
        expect((await app.inject({ method: 'PUT', url: playerUrl,
          headers: { authorization: 'Bearer outsider' }, payload: { ...playerDraft, portraitUrl: null } })).statusCode).toBe(403);
        expect((await app.inject({ method: 'PUT', url: playerUrl, headers,
          payload: { ...playerDraft, portraitUrl: 'data:image/webp;base64,' + 'AAAA'.repeat(16384) } })).statusCode).toBe(400);
      } finally {
        await pool.query('DELETE FROM domain_audit_events WHERE resource_type=$1 AND resource_id=$2', ['player', playerId]);
        await pool.query('DELETE FROM player_home_club_periods WHERE player_id=$1', [playerId]);
        await pool.query('DELETE FROM players WHERE id=$1', [playerId]);
      }

      const otherClub = await catalog.createClub(admin, {
        sportTypeId: sportId, name: 'Second Club', shortName: null,
        logoUrl: null, primaryColor: null, secondaryColor: null,
      });
      try {
        expect(otherClub.slug).not.toBe(accepted.json().slug);
        const headers = { authorization: 'Bearer manager' };
        const me = () => app.inject({ url: '/api/v1/me', headers });
        expect((await me()).json().clubRoles).toEqual([
          { clubId, clubName: 'Pirates 2026', logoUrl: body.logoUrl, role: 'manager' },
        ]);
        expect((await app.inject({ url: `${url}/teams`, headers })).json().items)
          .toMatchObject([{ id: teamId }]);
        expect((await app.inject({ url: `/api/v1/admin/clubs/${otherClub.id}`, headers })).statusCode)
          .toBe(403);
        await pool.query(
          "INSERT INTO club_staff_memberships (club_id, user_id, role) VALUES ($1, $2, 'editor')",
          [otherClub.id, manager.id],
        );
        expect((await me()).json().clubRoles).toEqual([
          { clubId, clubName: 'Pirates 2026', logoUrl: body.logoUrl, role: 'manager' },
          { clubId: otherClub.id, clubName: 'Second Club', logoUrl: null, role: 'editor' },
        ]);
        expect((await app.inject({ url: `/api/v1/admin/clubs/${otherClub.id}`, headers })).statusCode)
          .toBe(200);

        const slug = accepted.json().slug as string;
        const publicUrl = `/api/v1/public/clubs/${slug}`;
        expect((await app.inject(publicUrl)).statusCode).toBe(404);
        expect((await app.inject(`/api/v1/teams/${teamId}`)).statusCode).toBe(404);
        const publication = (published: boolean) => app.inject({
          method: 'PUT', url: `${url}/publication`, headers, payload: { published },
        });
        expect((await publication(true)).json()).toMatchObject({ slug, published: true });
        expect((await app.inject(`${publicUrl}/teams`)).json().items)
          .toMatchObject([{ id: teamId, clubId }]);
        expect((await app.inject(`/api/v1/public/clubs/${otherClub.slug}`)).statusCode).toBe(404);
        expect((await publication(false)).json()).toMatchObject({ slug, published: false });
        expect((await app.inject(publicUrl)).statusCode).toBe(404);

        const createNamedTeam = (name: string) => app.inject({
          method: 'POST', url: `${url}/teams`, headers, payload: teamInput(ageGroupId, name),
        });
        const pride = await createNamedTeam('Pride');
        const roar = await createNamedTeam('Roar');
        expect(pride.statusCode).toBe(201);
        expect(pride.json()).toMatchObject({ teamName: 'Pride', name: 'Pirates 2026 U16 Pride' });
        expect(roar.statusCode).toBe(201);
        expect(roar.json()).toMatchObject({ teamName: 'Roar', name: 'Pirates 2026 U16 Roar' });
        const duplicate = await createNamedTeam('PRIDE');
        expect(duplicate.statusCode).toBe(409);
        expect(duplicate.json()).toEqual({ error: { code: 'TEAM_NAME_EXISTS' } });

        const clubName = accepted.json().name as string;
        const renameToClubName = (id: string) => app.inject({
          method: 'PUT', url: `/api/v1/admin/teams/${id}`, headers,
          payload: { ...teamInput(ageGroupId, clubName), titleOverride: clubName },
        });
        const clubNameTeam = await renameToClubName(roar.json().id);
        expect(clubNameTeam.statusCode).toBe(200);
        expect(clubNameTeam.json().name).toBe(clubName);
        const rename = await renameToClubName(pride.json().id);
        expect(rename.statusCode).toBe(409);
        expect(rename.json()).toEqual({ error: { code: 'TEAM_NAME_EXISTS' } });

        const oldTeam = await app.inject({
          url: `/api/v1/admin/teams/${teamId}`, headers,
        });
        expect(oldTeam.json()).toMatchObject({ teamName: 'A', variantCode: 'A' });
      } finally {
        await pool.query('DELETE FROM domain_audit_events WHERE club_id = $1', [otherClub.id]);
        await pool.query('DELETE FROM clubs WHERE id = $1', [otherClub.id]);
      }
    } finally {
      await app.close();
    }
  });
});

describe('central age-group maintenance over HTTP and MCP', () => {
  it('shares validation, permissions, persistence and transactional audit across both transports', async () => {
    const origin = 'https://app.squadhub.cloud';
    const sessions = createBrowserSessions(pool, origin);
    const identity = { issuer: 'https://accounts.google.com', subject: 'age-group-mcp-test' };
    const managerIdentity = { ...identity, subject: 'age-group-manager-test' };
    await pool.query(
      'INSERT INTO user_identities (user_id, issuer, subject) VALUES ($1,$2,$3),($4,$2,$5)',
      [admin.id, identity.issuer, identity.subject, manager.id, managerIdentity.subject],
    );
    const auth = createAdminAuthentication(pool, null, sessions);
    const catalog = createCatalogMutationService(pool);
    const mcp = createMcpConnections(pool, origin + mcpPath);
    const app = createApp(createCatalogRepository(pool, true), {
      auth, mcp, catalog, reader: createCatalogRepository(pool),
      google: { sessions, oauth: {
        origin,
        authorizationUrl() { return new URL('https://accounts.google.com'); },
        async exchange() { return identity; },
      } },
    });
    let groupId: string | undefined;
    let mcpGroupId: string | undefined;
    const code = 'test-age-' + crypto.randomUUID();
    const body = { isActive: true, federationId, code, label: 'MU14', minAge: null, maxAge: 13, genderCategory: 'male' as const };
    try {
      const session = await sessions.create(identity);
      const managerSession = await sessions.create(managerIdentity);
      const adminCookies = { [sessionCookieName]: session! };
      const url = `/api/v1/admin/age-groups?sportTypeId=${sportId}`;
      const create = (payload: Record<string, unknown>, sessionToken = session!) => app.inject({
        method: 'POST', url, headers: { origin },
        cookies: { [sessionCookieName]: sessionToken }, payload,
      });
      expect((await app.inject({ method: 'POST', url, headers: { origin }, payload: body })).statusCode).toBe(401);
      expect((await create(body, managerSession!)).statusCode).toBe(403);
      for (const invalid of [
        { ...body, label: ' ' }, { ...body, minAge: 14, maxAge: 13 },
        { ...body, maxAge: -1 }, { ...body, maxAge: 32768 },
        { ...body, genderCategory: 'invalid' },
      ]) expect((await create(invalid)).statusCode).toBe(400);
      const { federationId: omitted, ...withoutFederation } = body;
      expect(omitted).toBe(federationId);
      expect((await create(withoutFederation)).statusCode).toBe(400);
      const created = await create(body);
      expect(created.statusCode).toBe(201);
      groupId = created.json().id;
      expect(created.json()).toMatchObject({ ...body, sportTypeId: sportId });
      const duplicate = await create(body);
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json()).toMatchObject({ error: { code: 'AGE_GROUP_CODE_EXISTS' } });
      expect((await app.inject({
        method: 'POST', url: `/api/v1/admin/age-groups?sportTypeId=${crypto.randomUUID()}`,
        headers: { origin }, cookies: adminCookies, payload: { ...body, code: code + '-other' },
      })).statusCode).toBe(400);

      const verifier = 'a'.repeat(43);
      const grant = await mcp.authorize(session!, createHash('sha256').update(verifier).digest('base64url'));
      const tokens = await mcp.exchange(grant!, verifier);
      const call = (name: string, args: unknown) => app.inject({
        method: 'POST', url: mcpPath, headers: { authorization: 'Bearer ' + tokens!.access_token },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      });
      const changed = { ...body, label: 'MU14 revised', maxAge: 14 };
      const mcpCreated = (await call('create_age_group', {
        query: { sportTypeId: sportId }, body: { ...body, code: code + '-mcp', label: 'MU12', maxAge: 11 },
      })).json().result;
      mcpGroupId = mcpCreated.structuredContent?.id;
      expect(mcpCreated).toMatchObject({ structuredContent: { label: 'MU12', maxAge: 11, sportTypeId: sportId } });
      expect((await call('update_age_group', { id: groupId, body: changed })).json().result)
        .toMatchObject({ structuredContent: { id: groupId, ...changed } });
      expect((await call('update_age_group', { id: groupId, body: { ...changed, minAge: 15 } })).json().result)
        .toMatchObject({ isError: true });
      expect((await call('create_age_group', { query: { sportTypeId: sportId }, body })).json().result)
        .toMatchObject({ isError: true });
      expect((await call('update_age_group', { id: crypto.randomUUID(), body: changed })).json().result.content[0].text)
        .toContain('AGE_GROUP_NOT_FOUND');
      const listed = await app.inject(`/api/v1/age-groups?sportTypeId=${sportId}`);
      expect(listed.json().items).toContainEqual({ id: groupId, sportTypeId: sportId, ...changed, federationName: 'Test Federation' });
      await expect(catalog.updateAgeGroup(editor, groupId!, body)).rejects.toMatchObject({ status: 403 });

      const usageUrl = `/api/v1/admin/age-groups/${ageGroupId}/usage`;
      expect((await app.inject({ url: usageUrl, cookies: { [sessionCookieName]: managerSession! } })).statusCode).toBe(403);
      const usage = await app.inject({ url: usageUrl, cookies: adminCookies });
      expect(usage.json()).toMatchObject({ teams: 3, total: 3 });
      const protectedDelete = await app.inject({ method: 'DELETE', url: `/api/v1/admin/age-groups/${ageGroupId}`, headers: { origin }, cookies: adminCookies });
      expect(protectedDelete.statusCode).toBe(409);
      expect(protectedDelete.json()).toMatchObject({ error: { code: 'AGE_GROUP_IN_USE', usage: { teams: 3 } } });
      expect((await app.inject({ method: 'DELETE', url: `/api/v1/admin/age-groups/${mcpGroupId}`, headers: { origin }, cookies: { [sessionCookieName]: managerSession! } })).statusCode).toBe(403);
      const mcpDraft = { ...body, code: code + '-mcp', label: 'MU12', maxAge: 11, isActive: false };
      expect((await call('update_age_group', { id: mcpGroupId, body: mcpDraft })).json().result)
        .toMatchObject({ structuredContent: { isActive: false } });
      expect((await app.inject(`/api/v1/age-groups?sportTypeId=${sportId}`)).json().items.some((item: { id: string }) => item.id === mcpGroupId)).toBe(false);
      const withInactive = (await app.inject(`/api/v1/age-groups?sportTypeId=${sportId}&includeInactive=true`)).json().items;
      expect(withInactive.at(-1)).toMatchObject({ id: mcpGroupId, isActive: false });
      expect((await call('get_age_group_usage', { id: mcpGroupId })).json().result).toMatchObject({ structuredContent: { total: 0 } });
      expect((await call('delete_age_group', { id: mcpGroupId })).json().result.isError).not.toBe(true);
      expect((await pool.query('SELECT id FROM age_groups WHERE id=$1', [mcpGroupId])).rowCount).toBe(0);
      expect((await pool.query("SELECT action FROM domain_audit_events WHERE resource_id=$1 AND action='age_group.delete'", [mcpGroupId])).rowCount).toBe(1);
      expect((await app.inject({ method: 'DELETE', url: `/api/v1/admin/age-groups/${crypto.randomUUID()}`, headers: { origin }, cookies: adminCookies })).statusCode).toBe(404);

      await pool.query('DELETE FROM system_administrators WHERE user_id=$1', [admin.id]);
      const revoked = await call('update_age_group', { id: groupId, body });
      expect(revoked.json().result.content[0].text).toContain('ACCESS_DENIED');
      const audit = await pool.query(
        `SELECT action, club_id, before_value, after_value FROM domain_audit_events
         WHERE resource_type='age_group' AND resource_id=$1 ORDER BY id`, [groupId],
      );
      expect(audit.rows).toEqual([
        { action: 'age_group.create', club_id: null, before_value: null,
          after_value: { id: groupId, sportTypeId: sportId, ...body } },
        { action: 'age_group.update', club_id: null,
          before_value: { id: groupId, sportTypeId: sportId, ...body },
          after_value: { id: groupId, sportTypeId: sportId, ...changed } },
      ]);
    } finally {
      await pool.query('INSERT INTO system_administrators (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [admin.id]);
      await app.close();
      for (const id of [groupId, mcpGroupId]) {
        if (!id) continue;
        await pool.query('DELETE FROM domain_audit_events WHERE resource_id=$1', [id]);
        await pool.query('DELETE FROM age_groups WHERE id=$1', [id]);
      }
      await pool.query('DELETE FROM user_identities WHERE issuer=$1 AND subject=ANY($2::text[])',
        [identity.issuer, [identity.subject, managerIdentity.subject]]);
    }
  });
});

describe('browser sessions in PostgreSQL', () => {
  it('only issues sessions for mapped identities and removes them on revocation', async () => {
    const sessions = createBrowserSessions(pool, 'https://app.squadhub.cloud');
    const identity = { issuer: 'https://accounts.google.com', subject: 'google-session-test' };
    await expect(sessions.create(identity)).resolves.toBeNull();
    await pool.query(
      'INSERT INTO user_identities (user_id, issuer, subject) VALUES ($1, $2, $3)',
      [admin.id, identity.issuer, identity.subject],
    );
    const token = await sessions.create(identity);
    expect(token).toBeTruthy();
    await expect(sessions.resolve(token!)).resolves.toEqual(admin);
    await sessions.destroy(token!);
    await expect(sessions.resolve(token!)).resolves.toBeNull();
    const newToken = await sessions.create(identity);
    await pool.query('DELETE FROM user_identities WHERE issuer = $1 AND subject = $2',
      [identity.issuer, identity.subject]);
    await expect(sessions.resolve(newToken!)).resolves.toBeNull();
  });
});

describe('authenticated MCP in PostgreSQL', () => {
  it('reuses the current user permissions for writes and rotates delegated tokens', async () => {
    const origin = 'https://app.squadhub.cloud';
    const sessions = createBrowserSessions(pool, origin);
    const identity = { issuer: 'https://accounts.google.com', subject: 'google-mcp-test' };
    await pool.query(
      'INSERT INTO user_identities (user_id, issuer, subject) VALUES ($1, $2, $3)',
      [editor.id, identity.issuer, identity.subject],
    );

    const mcp = createMcpConnections(pool, origin + mcpPath);
    const auth = createAdminAuthentication(pool, null, sessions);
    const app = createApp(createCatalogRepository(pool, true), {
      auth, mcp, reader: createCatalogRepository(pool), catalog: createCatalogMutationService(pool),
      google: {
        sessions,
        oauth: {
          origin,
          authorizationUrl() { return new URL('https://accounts.google.com'); },
          async exchange() { return identity; },
        },
      },
    });
    registerFederationRoutes(app, pool, auth);
    registerGameStatsRoutes(app, pool, auth);
    registerGamesRoutes(app, pool, auth);
    registerPlayerRoutes(app, pool, auth);
    registerCoachRoutes(app, pool, auth);

    try {
      const session = await sessions.create(identity);
      const verifier = 'v'.repeat(43);
      const code = await mcp.authorize(session!, createHash('sha256').update(verifier).digest('base64url'));
      const otherResource = createMcpConnections(pool, origin + '/elsewhere');
      await expect(otherResource.exchange(code!, verifier)).resolves.toBeNull();
      await expect(mcp.exchange(code!, 'x'.repeat(43))).resolves.toBeNull();
      const tokens = await mcp.exchange(code!, verifier);
      expect(tokens).toBeTruthy();
      await expect(mcp.exchange(code!, verifier)).resolves.toBeNull();

      const headers = { authorization: 'Bearer ' + tokens!.access_token };
      const list = await app.inject({
        method: 'POST', url: mcpPath, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(list.json().result.tools).toHaveLength(98);
      for (const name of ['create_opponent_team', 'update_opponent_team']) {
        expect(list.json().result.tools.find((tool: { name: string }) => tool.name === name))
          .toHaveProperty('inputSchema.properties.body.properties.ageGroupId');
      }
      expect(list.json().result.tools).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'set_competition_participant' }),
        expect.objectContaining({ name: 'select_club_competition' }),
        expect.objectContaining({ name: 'create_age_group' }),
        expect.objectContaining({ name: 'update_age_group' }),
        expect.objectContaining({ name: 'update_competition' }),
        expect.objectContaining({ name: 'list_competition_phases' }),
        expect.objectContaining({ name: 'create_competition_phase' }),
        expect.objectContaining({ name: 'update_competition_phase' }),
        expect.objectContaining({ name: 'delete_competition_phase' }),
        expect.objectContaining({ name: 'list_competition_phase_templates' }),
        expect.objectContaining({ name: 'create_competition_phase_template' }),
        expect.objectContaining({ name: 'update_competition_phase_template' }),
        expect.objectContaining({ name: 'delete_competition_phase_template' }),
        expect.objectContaining({ name: 'copy_competition_phase_templates' }),
      ]));
      expect(list.json().result.tools).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'list_roster_age_rules' }),
        expect.objectContaining({ name: 'create_federation' }),
        expect.objectContaining({ name: 'get_game_statistics' }),
        expect.objectContaining({ name: 'get_managed_team_results_summary' }),
        expect.objectContaining({ name: 'list_team_statistics_options' }),
        expect.objectContaining({ name: 'get_player_statistics' }),
        expect.objectContaining({ name: 'get_team_player_statistics' }),
        expect.objectContaining({ name: 'configure_club_stat_metric' }),
      ]));
      const call = (name: string, args: unknown) => app.inject({
        method: 'POST', url: mcpPath, headers,
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      });
      const teamResults = () => call('get_managed_team_results_summary', { id: teamId });
      const statisticsOptionsPath = '/api/v1/admin/teams/' + teamId + '/statistics-options';
      expect((await app.inject({ url: statisticsOptionsPath })).statusCode).toBe(401);
      const options = await app.inject({ url: statisticsOptionsPath, cookies: { [sessionCookieName]: session! } });
      expect(options.statusCode).toBe(200);
      expect(options.headers['cache-control']).toBe('private, no-store');
      expect(options.json()).toEqual({ items: expect.any(Array) });
      expect((await call('list_team_statistics_options', { id: teamId })).json().result)
        .toMatchObject({ structuredContent: options.json() });
      const rosterStats = () => call('get_team_player_statistics', { id: teamId, query: { seasonId: crypto.randomUUID() } });
      expect((await rosterStats()).json().result).toMatchObject({ structuredContent: { values: [] } });
      expect((await teamResults()).json().result).toMatchObject({
        structuredContent: { scoring: { overall: { played: 0, forPerGame: null, againstPerGame: null } } },
      });
      const update = () => call('update_team', { id: teamId, body: teamInput(ageGroupId, 'Pride MCP') });
      expect((await update()).json().result).toMatchObject({
        structuredContent: { id: teamId, teamName: 'Pride MCP' },
      });
      const deniedEnrollment = await call('set_competition_participant', {
        id: crypto.randomUUID(), body: { clubId, teamId, kind: 'own', selected: true },
      });
      expect(deniedEnrollment.json().result).toMatchObject({ isError: true });
      expect(deniedEnrollment.json().result.content[0].text).toContain('ACCESS_DENIED');
      const deniedPhase = await call('create_competition_phase', {
        id: crypto.randomUUID(), body: { kind: 'regular', name: 'Hauptrunde' },
      });
      expect(deniedPhase.json().result.content[0].text).toContain('ACCESS_DENIED');
      const deniedPhaseCopy = await call('copy_competition_phase_templates', { id: crypto.randomUUID() });
      expect(deniedPhaseCopy.json().result.content[0].text).toContain('ACCESS_DENIED');
      const rejected = await call('set_club_publication', { id: clubId, body: { published: true } });
      expect(rejected.json().result).toMatchObject({ isError: true });
      expect(rejected.json().result.content[0].text).toContain('ACCESS_DENIED');
      expect((await app.inject({ url: '/api/v1/me', headers })).statusCode).toBe(503);

      await pool.query(
        'UPDATE club_staff_memberships SET is_active = false WHERE user_id = $1 AND club_id = $2',
        [editor.id, clubId],
      );
      expect((await teamResults()).json().result.content[0].text).toContain('ACCESS_DENIED');
      expect((await rosterStats()).json().result.content[0].text).toContain('ACCESS_DENIED');
      const afterRevoke = await update();
      expect(afterRevoke.json().result.content[0].text).toContain('ACCESS_DENIED');

      const rotated = await mcp.refresh(tokens!.refresh_token);
      expect(rotated).toBeTruthy();
      await expect(mcp.resolve(tokens!.access_token)).resolves.toBeNull();
      await expect(mcp.resolve(rotated!.access_token)).resolves.toEqual(editor);
      await expect(mcp.refresh(tokens!.refresh_token)).resolves.toBeNull();
      await expect(mcp.resolve(rotated!.access_token)).resolves.toBeNull();
    } finally {
      await app.close();
      await pool.query('DELETE FROM user_identities WHERE issuer = $1 AND subject = $2',
        [identity.issuer, identity.subject]);
    }
  });
});

describe('competition maintenance through HTTP and MCP', () => {
  it('updates an existing league with current administrator rights and preserves entry constraints', async () => {
    const administrator = await createUser(true);
    const member = await createUser(false);
    const origin = 'https://app.squadhub.cloud';
    const sessions = createBrowserSessions(pool, origin);
    const mcp = createMcpConnections(pool, origin + mcpPath);
    const auth = createAdminAuthentication(pool, null, sessions);
    const app = createApp(createCatalogRepository(pool, true), {
      auth, mcp, reader: createCatalogRepository(pool), catalog: createCatalogMutationService(pool),
      google: { sessions, oauth: {
        origin, authorizationUrl() { return new URL('https://accounts.google.com'); },
        async exchange() { throw new Error('Login is not part of an MCP call'); },
      } },
    });
    registerGamesRoutes(app, pool, auth);
    const league = (await pool.query<{ id: string }>(
      "INSERT INTO competitions(sport_type_id,name,kind) VALUES ($1,'Unclassified league','league') RETURNING id",
      [sportId],
    )).rows[0].id;
    let edition: string | undefined;
    let season: string | undefined;
    let foreignFederation: string | undefined;
    const grants = new Map<string, { cookie: string; access: string }>();
    try {
      for (const actor of [administrator, member]) {
        const identity = { issuer: 'https://accounts.google.com', subject: crypto.randomUUID() };
        await pool.query('INSERT INTO user_identities(user_id,issuer,subject) VALUES ($1,$2,$3)',
          [actor.id, identity.issuer, identity.subject]);
        const cookie = (await sessions.create(identity))!;
        const verifier = 'v'.repeat(43);
        const code = await mcp.authorize(cookie, createHash('sha256').update(verifier).digest('base64url'));
        const token = await mcp.exchange(code!, verifier);
        grants.set(actor.id, { cookie, access: token!.access_token });
      }
      const call = (actor: Actor, name: string, args: unknown) => app.inject({
        method: 'POST', url: mcpPath,
        headers: { authorization: 'Bearer ' + grants.get(actor.id)!.access },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      });
      const body = { name: 'Official league', kind: 'league', federationId };
      const url = `/api/v1/admin/competitions/${league}`;
      const http = (actor: Actor, input: unknown, target = url) => app.inject({
        method: 'PUT', url: target, headers: { origin },
        cookies: { [sessionCookieName]: grants.get(actor.id)!.cookie }, payload: input as object,
      });
      expect((await http(member, body)).statusCode).toBe(403);
      expect((await call(member, 'update_competition', { id: league, body })).json().result.content[0].text)
        .toContain('ACCESS_DENIED');
      expect((await http(administrator, { ...body, sportTypeId: sportId })).statusCode).toBe(400);
      expect((await http(administrator, body, `/api/v1/admin/competitions/${crypto.randomUUID()}`)).statusCode).toBe(404);
      const saved = await http(administrator, body);
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toEqual({ id: league, sportTypeId: sportId, ...body });
      expect((await call(administrator, 'update_competition', {
        id: league, body: { ...body, name: 'Renamed through MCP' },
      })).json().result).toMatchObject({ structuredContent: { id: league, name: 'Renamed through MCP', federationId } });
      expect((await call(administrator, 'update_competition', {
        id: league, body: { ...body, federationId: crypto.randomUUID() },
      })).json().result.content[0].text).toContain('INVALID_RELATION');
      const foreignSport = (await pool.query<{ id: string }>('SELECT id FROM sport_types WHERE id<>$1 LIMIT 1', [sportId])).rows[0].id;
      foreignFederation = (await pool.query<{ id: string }>(
        "INSERT INTO federations(sport_type_id,code,name) VALUES ($1,$2,'Other sport') RETURNING id",
        [foreignSport, crypto.randomUUID()],
      )).rows[0].id;
      expect((await http(administrator, { ...body, federationId: foreignFederation })).statusCode).toBe(400);
      season = (await pool.query<{ id: string }>(
        "INSERT INTO seasons(sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,'Test','2026-07-01','2027-07-01') RETURNING id",
        [sportId, crypto.randomUUID()],
      )).rows[0].id;
      edition = (await pool.query<{ id: string }>(
        'INSERT INTO competition_seasons(competition_id,season_id) VALUES ($1,$2) RETURNING id', [league, season],
      )).rows[0].id;
      await pool.query('INSERT INTO team_entries(competition_season_id,team_id) VALUES ($1,$2)', [edition, teamId]);
      expect((await call(administrator, 'update_competition', {
        id: league, body: { ...body, federationId: null },
      })).json().result.content[0].text).toContain('INVALID_RELATION');
      expect((await pool.query('SELECT federation_id,name FROM competitions WHERE id=$1', [league])).rows[0])
        .toEqual({ federation_id: federationId, name: 'Renamed through MCP' });
      expect((await pool.query('SELECT team_id FROM team_entries WHERE competition_season_id=$1', [edition])).rows)
        .toEqual([{ team_id: teamId }]);
      const audit = await pool.query('SELECT action,before_value,after_value FROM domain_audit_events WHERE resource_id=$1 ORDER BY id', [league]);
      expect(audit.rows).toHaveLength(2);
      expect(audit.rows[0]).toMatchObject({ action: 'competition.update',
        before_value: { federationId: null }, after_value: { federationId } });
      await pool.query('DELETE FROM system_administrators WHERE user_id=$1', [administrator.id]);
      expect((await call(administrator, 'update_competition', { id: league, body })).json().result.content[0].text)
        .toContain('ACCESS_DENIED');
      expect((await http(administrator, body)).statusCode).toBe(403);
    } finally {
      await app.close();
      if (edition) {
        await pool.query('DELETE FROM team_entries WHERE competition_season_id=$1', [edition]);
        await pool.query('DELETE FROM competition_seasons WHERE id=$1', [edition]);
      }
      if (season) await pool.query('DELETE FROM seasons WHERE id=$1', [season]);
      await pool.query('DELETE FROM domain_audit_events WHERE resource_id=$1', [league]);
      await pool.query('DELETE FROM competitions WHERE id=$1', [league]);
      if (foreignFederation) await pool.query('DELETE FROM federations WHERE id=$1', [foreignFederation]);
      for (const actor of [administrator, member]) await pool.query('DELETE FROM app_users WHERE id=$1', [actor.id]);
    }
  });
});
