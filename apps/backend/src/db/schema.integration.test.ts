import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { createCatalogRepository } from '../repositories/catalogRepository.js';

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

describe('historical federation catalog', () => {
  it('returns memberships and rule overrides effective on the requested date', async () => {
    await inTransaction(async (client) => {
      const sport = await seedSport(client, 'federation_test');
      const otherSport = await seedSport(client, 'federation_other_test');
      const club = await seedClub(client, sport);
      const ageGroup = await seedAgeGroup(client, sport);
      await seedAgeGroup(client, otherSport);
      const { rows: [first, second] } = await client.query<{ id: string }>(
        `INSERT INTO federations (sport_type_id, code, name)
         VALUES ($1, 'A', 'Association A'), ($1, 'B', 'Association B')
         RETURNING id`,
        [sport],
      );
      await client.query(
        `INSERT INTO club_federation_memberships (club_id, federation_id, valid_from, valid_to)
         VALUES ($1, $2, '2026-01-01', '2026-07-01'), ($1, $3, '2026-01-01', NULL)`,
        [club, first.id, second.id],
      );
      const { rows: [oldRule, newRule] } = await client.query<{ id: string }>(
        `INSERT INTO federation_age_group_rules
           (federation_id, age_group_id, valid_from, valid_to, label_override, max_age_override)
         VALUES ($1, $2, '2026-01-01', '2026-07-01', 'Junior', 17),
                ($1, $2, '2026-07-01', NULL, NULL, 18)
         RETURNING id`,
        [first.id, ageGroup],
      );

      const app = createApp(createCatalogRepository(client));
      try {
        const memberships = `/api/v1/clubs/${club}/federations`;
        const ageGroups = `/api/v1/federations/${first.id}/age-groups`;
        const juneMemberships = await app.inject(`${memberships}?on=2026-06-30`);
        expect(juneMemberships.statusCode).toBe(200);
        expect(juneMemberships.json().items).toMatchObject([
          { id: first.id, validTo: '2026-07-01' },
          { id: second.id, validTo: null },
        ]);
        const julyMemberships = await app.inject(`${memberships}?on=2026-07-01`);
        expect(julyMemberships.json().items).toMatchObject([{ id: second.id }]);

        const beforeAnyRule = await app.inject(`${ageGroups}?on=2025-12-31`);
        expect(beforeAnyRule.json().items).toMatchObject([
          { id: ageGroup, label: 'U16', minAge: 14, maxAge: 16, ruleId: null },
        ]);
        const juneAgeGroups = await app.inject(`${ageGroups}?on=2026-06-30`);
        expect(juneAgeGroups.json().items).toMatchObject([
          { id: ageGroup, label: 'Junior', minAge: 14, maxAge: 17, ruleId: oldRule.id,
            ruleValidFrom: '2026-01-01', ruleValidTo: '2026-07-01' },
        ]);
        const julyAgeGroups = await app.inject(`${ageGroups}?on=2026-07-01`);
        expect(julyAgeGroups.json().items).toMatchObject([
          { id: ageGroup, label: 'U16', minAge: 14, maxAge: 18, ruleId: newRule.id,
            ruleValidFrom: '2026-07-01', ruleValidTo: null },
        ]);

        expect((await app.inject(`${ageGroups}?on=2026-02-30`)).statusCode).toBe(400);
        expect((await app.inject(memberships)).statusCode).toBe(400);
        const unknown = await app.inject(`/api/v1/federations/${club}/age-groups?on=2026-01-01`);
        expect(unknown.statusCode).toBe(404);
      } finally {
        await app.close();
      }
    });
  });
});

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
