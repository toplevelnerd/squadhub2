import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCatalogRepository } from '../repositories/catalogRepository.js';
import { createCatalogMutationService, type TeamInput } from '../services/catalogMutationService.js';
import { createApp } from '../app.js';
import { AuthorizationError, type Actor } from '../authorization/policy.js';
import type { AdminAuthentication } from '../authorization/authService.js';

let pool: pg.Pool;
let admin: Actor;
let manager: Actor;
let editor: Actor;
let outsider: Actor;
let clubId: string;
let teamId: string;
let ageGroupId: string;
let sportId: string;
const federationIds: string[] = [];
const seasonIds: string[] = [];

const auth: AdminAuthentication = {
  async authenticate(header) {
    if (header === 'Bearer admin') return admin;
    if (header === 'Bearer manager') return manager;
    if (header === 'Bearer editor') return editor;
    if (header === 'Bearer outsider') return outsider;
    throw new AuthorizationError(401, 'INVALID_TOKEN');
  },
  async listClubRoles() { return []; },
  memberships: {
    async getMembership() { return null; },
  },
};

const branding: TeamInput['branding'] = {
  logoMode: 'inherit',
  logoUrl: null,
  primaryColorMode: 'inherit',
  primaryColor: null,
  secondaryColorMode: 'inherit',
  secondaryColor: null,
};
const teamInput = (group: string, variant: string): TeamInput => ({
  ageGroupId: group,
  variantCode: variant,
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
  const group = await pool.query<{ id: string }>(
    `INSERT INTO age_groups (sport_type_id, code, label)
      VALUES ($1, $2, 'U16') RETURNING id`,
    [sportId, `test-${crypto.randomUUID()}`],
  );
  ageGroupId = group.rows[0].id;
  admin = await createUser(true);
  manager = await createUser(false);
  editor = await createUser(false);
  outsider = await createUser(false);
});

afterAll(async () => {
  if (!pool) return;
  if (teamId) {
    await pool.query('DELETE FROM competition_entries WHERE team_id = $1', [teamId]);
    await pool.query('DELETE FROM team_seasons WHERE team_id = $1', [teamId]);
  }
  await pool.query('DELETE FROM competition_seasons WHERE season_id = ANY($1::uuid[])', [seasonIds]);
  await pool.query('DELETE FROM competitions WHERE federation_id = ANY($1::uuid[])', [federationIds]);
  await pool.query('DELETE FROM federations WHERE id = ANY($1::uuid[])', [federationIds]);
  await pool.query('DELETE FROM seasons WHERE id = ANY($1::uuid[])', [seasonIds]);
  if (clubId) {
    await pool.query('DELETE FROM domain_audit_events WHERE club_id = $1', [clubId]);
    await pool.query('DELETE FROM teams WHERE club_id = $1', [clubId]);
    await pool.query('DELETE FROM clubs WHERE id = $1', [clubId]);
  }
  if (ageGroupId) await pool.query('DELETE FROM age_groups WHERE id = $1', [ageGroupId]);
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
    const app = createApp(createCatalogRepository(pool), { auth, catalog });
    try {
      const url = `/api/v1/admin/clubs/${clubId}`;
      const body = {
        name: 'Pirates 2026', shortName: 'PIR', logoUrl: null,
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
      expect(accepted.json().name).toBe('Pirates 2026');
      const invalid = await app.inject({
        method: 'PUT', url, headers: { authorization: 'Bearer manager' }, payload: { ...body, name: '' },
      });
      expect(invalid.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('registers one club team in league and cup with one shared season context', async () => {
    const calendar = await pool.query<{ id: string }>(
      `INSERT INTO seasons (
         label, time_zone, starts_on, regular_starts_on, regular_ends_before, ends_before
       )
       VALUES ('2026/27', 'UTC', '2026-07-01', '2026-07-01', '2027-07-01', '2027-07-01'),
              ('2027/28', 'UTC', '2027-07-01', '2027-07-01', '2028-07-01', '2028-07-01')
       RETURNING id`,
    );
    const [season, otherSeason] = calendar.rows;
    seasonIds.push(season.id, otherSeason.id);

    const { rows: [football] } = await pool.query<{ id: string }>(
      "SELECT id FROM sport_types WHERE code = 'soccer'",
    );
    const { rows: [basketballFederation, footballFederation] } = await pool.query<{ id: string }>(
      `INSERT INTO federations (sport_type_id, code, name)
       VALUES ($1, $3, 'Basketball Test Federation'), ($2, $3, 'Football Test Federation')
       RETURNING id`,
      [sportId, football.id, crypto.randomUUID()],
    );
    federationIds.push(basketballFederation.id, footballFederation.id);

    const { rows: [league, cup, footballLeague] } = await pool.query<{ id: string }>(
      `INSERT INTO competitions (federation_id, sport_type_id, code, name, kind)
       VALUES ($1, $2, 'L', 'Test League', 'league'),
              ($1, $2, 'C', 'Test Cup', 'cup'),
              ($3, $4, 'L', 'Football Test League', 'league')
       RETURNING id`,
      [basketballFederation.id, sportId, footballFederation.id, football.id],
    );
    const { rows: [leagueEdition, cupEdition, footballEdition, laterLeagueEdition] } = await pool.query<{ id: string }>(
      `INSERT INTO competition_seasons (competition_id, season_id, sport_type_id)
       VALUES ($1, $4, $5), ($2, $4, $5), ($3, $6, $7), ($1, $6, $5)
       RETURNING id`,
      [league.id, cup.id, footballLeague.id, season.id, sportId, otherSeason.id, football.id],
    );

    const app = createApp(createCatalogRepository(pool), { auth, catalog: createCatalogMutationService(pool) });
    try {
      const url = `/api/v1/admin/clubs/${clubId}/teams/${teamId}/competition-entries`;
      const register = (competitionSeasonId: string, bearer = 'manager', path = url) => app.inject({
        method: 'POST', url: path, headers: { authorization: `Bearer ${bearer}` }, payload: { competitionSeasonId },
      });
      expect((await register(leagueEdition.id, 'unknown')).statusCode).toBe(401);
      expect((await register(leagueEdition.id, 'editor')).statusCode).toBe(403);
      expect((await register(leagueEdition.id, 'outsider')).statusCode).toBe(403);
      expect((await register(leagueEdition.id, 'admin', url.replace(clubId, season.id))).statusCode).toBe(404);
      expect((await register(season.id)).statusCode).toBe(404);

      const registered = await Promise.all([
        register(leagueEdition.id),
        register(cupEdition.id),
      ]);
      expect(registered.map((response) => response.statusCode)).toEqual([201, 201]);
      expect(registered.map((response) => response.json())).toMatchObject([
        { teamId, seasonId: season.id, competitionSeasonId: leagueEdition.id },
        { teamId, seasonId: season.id, competitionSeasonId: cupEdition.id },
      ]);
      expect((await register(leagueEdition.id)).statusCode).toBe(409);
      expect((await register(footballEdition.id)).statusCode).toBe(400);

      const contexts = await pool.query<{ season_id: string }>(
        'SELECT season_id FROM team_seasons WHERE team_id = $1',
        [teamId],
      );
      expect(contexts.rows).toEqual([{ season_id: season.id }]);
      const audited = await pool.query<{ resource_id: string }>(
        `SELECT resource_id FROM domain_audit_events
         WHERE club_id = $1 AND action = 'competition.entry.create'`,
        [clubId],
      );
      expect(audited.rows.map((event) => event.resource_id).sort())
        .toEqual(registered.map((response) => response.json().id).sort());

      await expect(pool.query(
        `INSERT INTO competition_entries (competition_season_id, team_id, season_id, sport_type_id)
         VALUES ($1, $2, $3, $4)`,
        [laterLeagueEdition.id, teamId, season.id, sportId],
      )).rejects.toMatchObject({ code: '23503' });
    } finally {
      await app.close();
    }
  });
});
