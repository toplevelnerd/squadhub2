import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveSeason } from '../services/seasonResolver.js';

let pool: pg.Pool;

beforeAll(() => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required for integration tests');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});

afterAll(async () => {
  await pool?.end();
});

async function inTransaction(action: (client: PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await action(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

async function seedSport(client: PoolClient, code: string) {
  const existing = await client.query<{ id: string }>(
    'SELECT id FROM sport_types WHERE code = $1',
    [code],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const created = await client.query<{ id: string }>(
    'INSERT INTO sport_types (code, label) VALUES ($1, $2) RETURNING id',
    [code, code],
  );
  return created.rows[0].id;
}
async function seedClub(client: PoolClient, sportId: string) {
  const r = await client.query<{ id: string }>(
    'INSERT INTO clubs (sport_type_id, name) VALUES ($1, $2) RETURNING id',
    [sportId, 'Pirates'],
  );
  return r.rows[0].id;
}
async function seedAgeGroup(client: PoolClient, sportId: string) {
  const r = await client.query<{ id: string }>(
    'INSERT INTO age_groups (sport_type_id, code, label, min_age, max_age) VALUES ($1, $2, $3, 14, 16) RETURNING id',
    [sportId, 'U16', 'U16'],
  );
  return r.rows[0].id;
}

describe('catalog relational invariants', () => {
  it('allows U16 A/B while rejecting the same team variant twice', async () => {
    await inTransaction(async (client) => {
      const sport = await seedSport(client, 'basketball');
      const club = await seedClub(client, sport);
      const ageGroup = await seedAgeGroup(client, sport);
      const insert = 'INSERT INTO teams (club_id, age_group_id, variant_code) VALUES ($1, $2, $3)';
      await client.query(insert, [club, ageGroup, 'A']);
      await client.query(insert, [club, ageGroup, 'B']);
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM teams WHERE club_id = $1', [club],
      );
      expect(count.rows[0].count).toBe('2');
      await client.query('SAVEPOINT duplicate_team');
      await expect(client.query(insert, [club, ageGroup, 'A']))
        .rejects.toMatchObject({ code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT duplicate_team');
    });
  });

  it('rejects a team whose age group belongs to another sport', async () => {
    await inTransaction(async (client) => {
      const basketball = await seedSport(client, 'basketball');
      const football = await seedSport(client, 'football');
      const club = await seedClub(client, basketball);
      const ageGroup = await seedAgeGroup(client, football);
      await expect(client.query(
        'INSERT INTO teams (club_id, age_group_id, variant_code) VALUES ($1, $2, $3)',
        [club, ageGroup, 'A'],
      )).rejects.toMatchObject({ code: '23514' });
    });
  });

  it('allows multiple same-sport federations but rejects mismatched federation', async () => {
    await inTransaction(async (client) => {
      const basketball = await seedSport(client, 'basketball');
      const football = await seedSport(client, 'football');
      const club = await seedClub(client, basketball);
      const a = await client.query<{ id: string }>(
        'INSERT INTO federations (sport_type_id, code, name) VALUES ($1, $2, $3) RETURNING id',
        [basketball, 'A', 'Association A'],
      );
      const b = await client.query<{ id: string }>(
        'INSERT INTO federations (sport_type_id, code, name) VALUES ($1, $2, $3) RETURNING id',
        [basketball, 'B', 'Association B'],
      );
      const other = await client.query<{ id: string }>(
        'INSERT INTO federations (sport_type_id, code, name) VALUES ($1, $2, $3) RETURNING id',
        [football, 'C', 'Association C'],
      );
      const insert = 'INSERT INTO club_federation_memberships (club_id, federation_id, valid_from) VALUES ($1, $2, $3)';
      await client.query(insert, [club, a.rows[0].id, '2026-07-01']);
      await client.query(insert, [club, b.rows[0].id, '2026-07-01']);
      await expect(client.query(insert, [club, other.rows[0].id, '2026-07-01']))
        .rejects.toMatchObject({ code: '23514' });
    });
  });

  it('distinguishes inherited versus cleared values using typed override modes', async () => {
    await inTransaction(async (client) => {
      const sport = await seedSport(client, 'basketball');
      const club = await seedClub(client, sport);
      const ageGroup = await seedAgeGroup(client, sport);
      const t = await client.query<{ id: string }>(
        'INSERT INTO teams (club_id, age_group_id, variant_code) VALUES ($1, $2, $3) RETURNING id',
        [club, ageGroup, 'A'],
      );
      await client.query(
        "INSERT INTO team_branding_overrides (team_id, logo_mode) VALUES ($1, 'clear')",
        [t.rows[0].id],
      );
      await client.query('SAVEPOINT invalid_override');
      await expect(client.query(
        "UPDATE team_branding_overrides SET primary_color_mode = 'override' WHERE team_id = $1",
        [t.rows[0].id],
      )).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT invalid_override');
    });
  });
});

const insertSeason = `
  INSERT INTO seasons (
    label, time_zone, starts_on, regular_starts_on, regular_ends_before, ends_before
  ) VALUES ($1, $2, $3, $4, $5, $6)
  RETURNING id
`;

describe('season calendar', () => {
  it('switches phases at local midnight across daylight-saving changes', async () => {
    await inTransaction(async (client) => {
      await client.query("SET LOCAL TIME ZONE 'America/Los_Angeles'");
      const { rows: [season] } = await client.query<{ id: string }>(insertSeason, [
        '2026/27', 'Europe/Vienna', '2026-10-01', '2026-11-01', '2027-04-01', '2027-05-01',
      ]);
      const cases = [
        ['2026-09-30T21:59:59.999Z', '2026-09-30', null],
        ['2026-09-30T22:00:00.000Z', '2026-10-01', 'pre'],
        ['2026-10-31T22:59:59.999Z', '2026-10-31', 'pre'],
        ['2026-10-31T23:00:00.000Z', '2026-11-01', 'regular'],
        ['2027-03-31T21:59:59.999Z', '2027-03-31', 'regular'],
        ['2027-03-31T22:00:00.000Z', '2027-04-01', 'post'],
        ['2027-04-30T21:59:59.999Z', '2027-04-30', 'post'],
        ['2027-04-30T22:00:00.000Z', '2027-05-01', null],
      ] as const;

      for (const [at, localDate, phase] of cases) {
        expect(await resolveSeason(client, season.id, new Date(at))).toEqual({
          id: season.id, label: '2026/27', timeZone: 'Europe/Vienna', localDate, phase,
        });
      }
    });
  });

  it('resolves regular-only seasons by ID even when calendars overlap', async () => {
    await inTransaction(async (client) => {
      const { rows: [calendar] } = await client.query<{ id: string }>(insertSeason, [
        '2027', 'UTC', '2027-01-01', '2027-01-01', '2028-01-01', '2028-01-01',
      ]);
      await client.query(insertSeason, [
        '2026/27', 'UTC', '2026-10-01', '2026-11-01', '2027-04-01', '2027-05-01',
      ]);
      const at = new Date('2027-01-01T00:00:00Z');
      expect(await resolveSeason(client, calendar.id, at)).toMatchObject({
        label: '2027', phase: 'regular',
      });
      const phases = await client.query<{ phase: string }>(
        'SELECT phase FROM season_phases WHERE season_id = $1',
        [calendar.id],
      );
      expect(phases.rows).toEqual([{ phase: 'regular' }]);
      expect(await resolveSeason(client, '00000000-0000-4000-8000-000000000000', at))
        .toBeNull();
    });
  });

  it.each([
    ['an empty regular phase', 'UTC', '2026-10-01', '2026-10-01', '2026-10-01', '2027-05-01'],
    ['a regular phase before the season', 'UTC', '2026-10-01', '2026-09-01', '2027-04-01', '2027-05-01'],
    ['a regular phase ending after the season', 'UTC', '2026-10-01', '2026-11-01', '2027-06-01', '2027-05-01'],
    ['an unknown time zone', 'Europe/Unknown', '2026-10-01', '2026-11-01', '2027-04-01', '2027-05-01'],
  ])('rejects %s', async (_case, timeZone, start, regularStart, regularEnd, end) => {
    await inTransaction(async (client) => {
      await expect(client.query(insertSeason, ['2026/27', timeZone, start, regularStart, regularEnd, end]))
        .rejects.toMatchObject({ code: '23514' });
    });
  });
});
