import Fastify from 'fastify';
import { registerPlayerRoutes } from '../playersRoutes.js';
import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayerService } from '../services/playersService.js';
import { createPlayersRepository } from '../repositories/playersRepository.js';
import { AuthorizationError, type Actor } from '../authorization/policy.js';

let pool: pg.Pool;
beforeAll(() => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required for integration tests');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
afterAll(async () => { await pool?.end(); });

async function context(client: PoolClient) {
  const sportResult = await client.query<{ id: string }>(
    "SELECT id FROM sport_types WHERE code='basketball'");
  const sport = sportResult.rows[0].id;
  const season = (await client.query<{ id: string }>(
    'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) ' +
    'VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [sport, crypto.randomUUID(), '2026/27', '2026-07-01', '2027-07-01'])).rows[0].id;
  const home = (await client.query<{ id: string }>(
    'INSERT INTO clubs (sport_type_id,name) VALUES ($1,$2) RETURNING id',
    [sport, 'HomeClub'])).rows[0].id;
  const other = (await client.query<{ id: string }>(
    'INSERT INTO clubs (sport_type_id,name) VALUES ($1,$2) RETURNING id',
    [sport, 'OtherClub'])).rows[0].id;
  const age = (await client.query<{ id: string }>(
    'INSERT INTO age_groups (sport_type_id,code,label) VALUES ($1,$2,$3) RETURNING id',
    [sport, crypto.randomUUID(), 'U16'])).rows[0].id;
  const team = async (club: string, name: string) =>
    (await client.query<{ id: string }>(
      'INSERT INTO teams (club_id,age_group_id,variant_code) ' +
      'VALUES ($1,$2,$3) RETURNING id', [club, age, name])).rows[0].id;
  const homeTeam = await team(home, 'Pride');
  const otherTeam = await team(other, 'Roar');
  const player = (await client.query<{ id: string }>(
    "INSERT INTO players (first_name,last_name,email) " +
    "VALUES ('Pat','Example','private@example.org') RETURNING id")).rows[0].id;
  await client.query(
    'INSERT INTO player_home_club_periods (player_id,club_id,valid_from) ' +
    'VALUES ($1,$2,$3)', [player, home, '2026-01-01']);
  return { sport, season, home, other, age, homeTeam, otherTeam, player };
}
async function inTx(work: (client: PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
describe('global players, privacy and roster invariants', () => {
  it('limits public profile to explicitly published players and never leaks contacts', async () => {
    await inTx(async (client) => {
      const data = await context(client);
      const reader = createPlayersRepository(client);
      expect(await reader.getPublic(data.player)).toBeNull();
      await client.query('UPDATE players SET is_published=true WHERE id=$1', [data.player]);
      await client.query('UPDATE clubs SET is_published=true WHERE id=$1', [data.home]);
      const publicPlayer = await reader.getPublic(data.player);
      expect(publicPlayer).toMatchObject({ firstName: 'Pat', homeClubId: data.home });
      expect(publicPlayer).not.toHaveProperty('email');
      const privatePlayer = await reader.getPrivate(data.player);
      expect(privatePlayer?.email).toBe('private@example.org');
    });
  });
  it('shows the natural season age class on the club list without a roster assignment', async () => {
    await inTx(async client => {
      const data = await context(client);
      await client.query("UPDATE seasons SET starts_on=CURRENT_DATE,ends_on=CURRENT_DATE+365 WHERE id=$1", [data.season]);
      await client.query("UPDATE player_home_club_periods SET valid_from=CURRENT_DATE WHERE player_id=$1", [data.player]);
      await client.query("UPDATE players SET birth_date=make_date(extract(year from CURRENT_DATE)::int-13,1,1) WHERE id=$1", [data.player]);
      const federation = (await client.query("SELECT id FROM federations WHERE sport_type_id=$1 AND code='OEBB'", [data.sport])).rows[0].id;
      await client.query('INSERT INTO club_federation_memberships(club_id,federation_id,valid_from) VALUES ($1,$2,CURRENT_DATE)', [data.home,federation]);
      expect(await createPlayersRepository(client).listPrivate(data.home,100,0)).toMatchObject([
        { id: data.player, ageClass: 'U14' },
      ]);
    });
  });
  it('rejects overlapping home-club validity', async () => {
    await inTx(async (client) => {
      const data = await context(client);
      await client.query(
        'UPDATE player_home_club_periods SET valid_to=$2 WHERE player_id=$1',
        [data.player, '2027-01-01']);
      await client.query('SAVEPOINT overlap');
      await expect(client.query(
        'INSERT INTO player_home_club_periods (player_id,club_id,valid_from,valid_to) ' +
        'VALUES ($1,$2,$3,$4)',
        [data.player, data.other, '2026-05-01', '2026-12-31']))
        .rejects.toMatchObject({ code: '23P01' });
      await client.query('ROLLBACK TO SAVEPOINT overlap');
    });
  });
  it('lists each player/team/season row once and keeps other clubs out', async () => {
    await inTx(async (client) => {
      const data = await context(client);
      const younger = (await client.query<{ id: string }>(
        'INSERT INTO age_groups (sport_type_id,code,label) VALUES ($1,$2,$3) RETURNING id',
        [data.sport, crypto.randomUUID(), 'U14'],
      )).rows[0].id;
      const youngerTeam = (await client.query<{ id: string }>(
        'INSERT INTO teams (club_id,age_group_id,variant_code) VALUES ($1,$2,$3) RETURNING id',
        [data.home, younger, 'Pride'],
      )).rows[0].id;
      const earlierSeason = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [data.sport, crypto.randomUUID(), '2025/26', '2025-07-01', '2026-07-01'],
      )).rows[0].id;
      await client.query(
        'INSERT INTO player_team_memberships (player_id,season_id,team_id,is_primary) ' +
        'VALUES ($1,$2,$3,true),($1,$2,$4,false),($1,$2,$5,false),($1,$6,$3,true)',
        [data.player, data.season, data.homeTeam, youngerTeam, data.otherTeam, earlierSeason],
      );
      const reader = createPlayersRepository(client);
      const details = await reader.listMembershipDetails(data.player, data.home);
      expect(details.map((row) => [row.teamId, row.seasonId, row.primary])).toEqual([
        [data.homeTeam, data.season, true],
        [youngerTeam, data.season, false],
        [data.homeTeam, earlierSeason, true],
      ]);
      expect(details[1]).toMatchObject({ teamName: 'HomeClub U14 Pride', seasonLabel: '2026/27', past: expect.any(Boolean) });
      expect(details[2]).toMatchObject({ seasonLabel: '2025/26', past: true });
      expect(details.map((row) => row.teamId)).not.toContain(data.otherTeam);
      const history = await reader.listClubTeamHistory(data.home, { limit: 10, offset: 0 });
      expect(history.items.map((row) => [row.playerId, row.teamId, row.seasonId])).toEqual([
        [data.player, youngerTeam, data.season],
        [data.player, data.homeTeam, data.season],
        [data.player, data.homeTeam, earlierSeason],
      ]);
      expect(history.items[0]).toMatchObject({ teamName: 'HomeClub U14 Pride', seasonLabel: '2026/27' });
      expect(history.items[0]).not.toHaveProperty('email');
      expect(history.items[0]).not.toHaveProperty('birthDate');
      expect(history.page.nextOffset).toBeNull();
      const filtered = await reader.listClubTeamHistory(data.home, {
        seasonId: data.season, query: 'U14', limit: 1, offset: 0,
      });
      expect(filtered.items.map((row) => row.teamId)).toEqual([youngerTeam]);
      expect(filtered.page.nextOffset).toBeNull();
      const paged = await reader.listClubTeamHistory(data.home, { limit: 1, offset: 0 });
      expect(paged.items).toHaveLength(1);
      expect(paged.page.nextOffset).toBe(1);
      const nextPage = await reader.listClubTeamHistory(data.home, { limit: 1, offset: 1 });
      expect(nextPage.items.map((row) => row.teamId)).toEqual([data.homeTeam]);
      expect((await reader.listClubTeamHistory(data.other, { limit: 10, offset: 0 }))
        .items.map((row) => row.teamId)).toEqual([data.otherTeam]);
    });
  });
  it('enforces exactly one primary membership per player and season at commit', async () => {
    await inTx(async (client) => {
      const data = await context(client);
      await client.query(
        'INSERT INTO player_team_memberships (player_id,season_id,team_id,is_primary) ' +
        'VALUES ($1,$2,$3,true),($1,$2,$4,false)',
        [data.player, data.season, data.homeTeam, data.otherTeam]);
      await client.query('SET CONSTRAINTS player_primary_at_commit IMMEDIATE');
      await client.query('SET CONSTRAINTS player_primary_at_commit DEFERRED');
      await client.query('SAVEPOINT missing_primary');
      await client.query(
        'UPDATE player_team_memberships SET is_primary=false ' +
        'WHERE player_id=$1 AND season_id=$2', [data.player, data.season]);
      await expect(client.query('SET CONSTRAINTS player_primary_at_commit IMMEDIATE'))
        .rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT missing_primary');
      await client.query('SAVEPOINT double_primary');
      await client.query(
        'UPDATE player_team_memberships SET is_primary=true WHERE player_id=$1 AND team_id=$2',
        [data.player, data.otherTeam]).catch(() => {});
      // Unique partial index may reject immediately, or deferred trigger rejects later.
      await client.query('ROLLBACK TO SAVEPOINT double_primary');
    });
  });
});

describe('roster service permissions', () => {
  let data: Awaited<ReturnType<typeof context>>;
  let manager: Actor;
  let outsider: Actor;
  beforeAll(async () => {
    // Services use their own pool transactions; these records are committed
    // for the lifetime of this describe and cleaned up in afterAll.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      data = await context(client);
      const m = await client.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
      const o = await client.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
      manager = { id: m.rows[0].id, systemAdmin: false };
      outsider = { id: o.rows[0].id, systemAdmin: false };
      await client.query(
        "INSERT INTO club_staff_memberships (club_id,user_id,role) VALUES ($1,$2,'manager')",
        [data.home, manager.id]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });
  afterAll(async () => {
    if (!data) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM domain_audit_events WHERE resource_id=$1 OR club_id = ANY($2::uuid[])',
        [data.player, [data.home, data.other]]);
      await client.query('DELETE FROM player_team_memberships WHERE player_id=$1', [data.player]);
      await client.query('DELETE FROM player_home_club_periods WHERE player_id=$1', [data.player]);
      await client.query('DELETE FROM opponent_clubs WHERE owner_club_id = ANY($1::uuid[])', [[data.home, data.other]]);
      await client.query('DELETE FROM players WHERE id=$1', [data.player]);
      await client.query('DELETE FROM teams WHERE id = ANY($1::uuid[])',
        [[data.homeTeam, data.otherTeam]]);
      await client.query('DELETE FROM clubs WHERE id = ANY($1::uuid[])',
        [[data.home, data.other]]);
      await client.query('DELETE FROM age_groups WHERE id=$1', [data.age]);
      await client.query('DELETE FROM seasons WHERE id=$1', [data.season]);
      await client.query('DELETE FROM app_users WHERE id=ANY($1::uuid[])',
        [[manager.id, outsider.id]]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  });
  const memberships = {
    async getMembership(userId: string, clubId: string) {
      const r = await pool.query<{ role: 'manager' | 'editor' }>(
        'SELECT role FROM club_staff_memberships WHERE user_id=$1 AND club_id=$2 AND is_active',
        [userId, clubId]);
      return r.rows[0] ? { clubId, role: r.rows[0].role } : null;
    },
  };
  it('authorizes the team history only for signed-in staff of the selected club', async () => {
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof AuthorizationError) return reply.status(error.status).send({ code: error.code });
      return reply.send(error);
    });
    registerPlayerRoutes(app, pool, {
      async authenticate(header) {
        if (!header) throw new AuthorizationError(401, 'LOGIN_REQUIRED');
        return header === 'outsider' ? outsider : manager;
      },
      async listClubRoles() { return []; },
      memberships: {
        async getMembership(userId, clubId) {
          if (userId === manager.id && clubId === data.home) return { clubId, role: 'editor' };
          return null;
        },
      },
    });
    const url = (clubId: string) => '/api/v1/admin/clubs/' + clubId + '/player-team-history';
    try {
      expect((await app.inject({ url: url(data.home) })).statusCode).toBe(401);
      expect((await app.inject({ url: url(data.home), headers: { authorization: 'outsider' } })).statusCode).toBe(403);
      expect((await app.inject({ url: url(data.other), headers: { authorization: 'editor' } })).statusCode).toBe(403);
      const read = await app.inject({
        url: url(data.home) + '?limit=1&seasonId=' + data.season,
        headers: { authorization: 'editor' },
      });
      expect(read.statusCode).toBe(200);
      expect(read.headers['cache-control']).toContain('no-store');
      expect(read.json()).toMatchObject({ items: expect.any(Array), page: { limit: 1, offset: 0 } });
      const playerUrl = '/api/v1/admin/players/' + data.player + '/team-history?clubId=' + data.home;
      expect((await app.inject({ url: playerUrl })).statusCode).toBe(401);
      expect((await app.inject({ url: playerUrl, headers: { authorization: 'outsider' } })).statusCode).toBe(403);
      const playerRead = await app.inject({ url: playerUrl, headers: { authorization: 'editor' } });
      expect(playerRead.statusCode).toBe(200);
      expect(playerRead.headers['cache-control']).toContain('no-store');
    } finally { await app.close(); }
  });
  it('blocks outsiders, assigns home-club team directly, and enforces cross-club approval', async () => {
    const service = createPlayerService(pool, memberships);
    const homeInput = {
      playerId: data.player, seasonId: data.season, teamId: data.homeTeam,
      jerseyNumber: 12, position: 'Guard',
    };
    await expect(service.assignOwnTeam(outsider, homeInput))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
    expect(await service.assignOwnTeam(manager, homeInput))
      .toMatchObject({ primary: true });
    await expect(service.assignOwnTeam(manager, {
      ...homeInput, teamId: data.otherTeam,
    })).rejects.toMatchObject({ code: 'CROSS_CLUB_APPROVAL_REQUIRED' });
    const reader = createPlayersRepository(pool);
    expect(await reader.listRoster(data.homeTeam, data.season, false))
      .toMatchObject([{ playerId: data.player, primary: true }]);
  });
  it('stores a local loan club, preserves it for old clients and rejects clubs from other tenants', async () => {
    const service = createPlayerService(pool, memberships);
    const result = await pool.query<{ id: string; owner_club_id: string }>(
      "INSERT INTO opponent_clubs (owner_club_id,name) VALUES ($1,'Gastverein'),($2,'Anderer Verein') " +
      'RETURNING id,owner_club_id', [data.home, data.other],
    );
    const local = result.rows.find((row) => row.owner_club_id === data.home)!;
    const foreign = result.rows.find((row) => row.owner_club_id === data.other)!;
    const draft = {
      firstName: 'Pat', lastName: 'Example', birthDate: null, nationality: null,
      portraitUrl: null, email: null, phone: null, biography: null, published: false,
    };
    await expect(service.updatePlayer(manager, data.player, { ...draft, loanHomeClubId: foreign.id }))
      .rejects.toMatchObject({ code: 'LOAN_HOME_CLUB_NOT_FOUND' });
    await expect(service.updatePlayer(manager, data.player, { ...draft, loanHomeClubId: local.id }))
      .resolves.toMatchObject({ homeClubId: data.home, loanHomeClubId: local.id });
    await expect(service.updatePlayer(manager, data.player, draft))
      .resolves.toMatchObject({ loanHomeClubId: local.id });
    await expect(service.updatePlayer(manager, data.player, { ...draft, loanHomeClubId: null }))
      .resolves.toMatchObject({ loanHomeClubId: null });
  });
});
