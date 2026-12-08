import { readFile } from 'node:fs/promises';
import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFederationRepository } from '../repositories/federationRepository.js';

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
  it('derives independent roster birth-date limits from club federation rules and verifies season context', async () => {
    await inTransaction(async (client) => {
      const sport = await seedSport(client, 'basketball');
      const club = await seedClub(client, sport);
      const age = await seedAgeGroup(client, sport);
      const team = (await client.query<{ id: string }>(
        'INSERT INTO teams (club_id, age_group_id, variant_code) VALUES ($1,$2,$3) RETURNING id',
        [club, age, 'A'])).rows[0].id;
      const seasonId = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id, code, label, starts_on, ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [sport, 'test-cutoff-season', '2026/27', '2026-07-01', '2027-07-01'])).rows[0].id;
      const catalog = createFederationRepository(client);
      const a = (await catalog.create(sport, {
        code: 'TEST_ALFA', name: 'Alfa', month: 12, day: 31, yearBasis: 'season_start',
      }))!;
      const b = (await catalog.create(sport, {
        code: 'TEST_BETA', name: 'Beta', month: 1, day: 1, yearBasis: 'season_end',
      }))!;
      await client.query(
        "INSERT INTO club_federation_memberships (club_id, federation_id, valid_from) VALUES ($1,$2,'2026-07-01'),($1,$3,'2026-07-01')",
        [club, a.id, b.id]);
      expect(await catalog.rosterRules(team, seasonId)).toEqual([
        { id: a.id, name: 'Alfa', firstEligibleBirthDate: '2011-01-01' },
        { id: b.id, name: 'Beta', firstEligibleBirthDate: '2011-01-02' },
      ]);
    });
  });
  it('allows Pride and Roar in one age group while rejecting case-only duplicates', async () => {
    await inTransaction(async (client) => {
      const sport = await seedSport(client, 'basketball');
      const club = await seedClub(client, sport);
      const ageGroup = await seedAgeGroup(client, sport);
      const insert = 'INSERT INTO teams (club_id, age_group_id, variant_code) VALUES ($1, $2, $3)';
      await client.query(insert, [club, ageGroup, 'Pride']);
      await client.query(insert, [club, ageGroup, 'Roar']);
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM teams WHERE club_id = $1', [club],
      );
      expect(count.rows[0].count).toBe('2');
      await client.query('SAVEPOINT duplicate_team');
      await expect(client.query(insert, [club, ageGroup, 'PRIDE']))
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

describe('club creator membership backfill', () => {
  it('repairs unassigned clubs with a recorded administrator and preserves existing role states', async () => {
    const migration = await readFile(new URL('../../migrations/0007_assign_club_creators.sql', import.meta.url), 'utf8');
    await inTransaction(async (client) => {
      const sportId = await seedSport(client, 'basketball');
      const repairable = await seedClub(client, sportId);
      const alreadyAssigned = await seedClub(client, sportId);
      const formerAdminClub = await seedClub(client, sportId);
      const ambiguousClub = await seedClub(client, sportId);
      const { rows: [creator, otherUser] } = await client.query<{ id: string }>(
        "INSERT INTO app_users (id) VALUES (gen_random_uuid()), (gen_random_uuid()) RETURNING id",
      );
      await client.query('INSERT INTO system_administrators (user_id) VALUES ($1)', [creator.id]);
      await client.query(
        `INSERT INTO domain_audit_events (actor_user_id, club_id, resource_type, resource_id, action)
         VALUES ($1, $3, 'club', $3, 'club.create'),
           ($1, $4, 'club', $4, 'club.create'), ($2, $5, 'club', $5, 'club.create'),
           ($1, $6, 'club', $6, 'club.create'), ($2, $6, 'club', $6, 'club.create')`,
        [creator.id, otherUser.id, repairable, alreadyAssigned, formerAdminClub, ambiguousClub],
      );
      await client.query(
        `INSERT INTO club_staff_memberships (club_id, user_id, role, is_active)
         VALUES ($1, $2, 'editor', false)`,
        [alreadyAssigned, otherUser.id],
      );

      await client.query(migration);
      await client.query(migration);

      const memberships = await client.query(
        `SELECT club_id, user_id, role, is_active
         FROM club_staff_memberships WHERE club_id = ANY($1::uuid[])`,
        [[repairable, alreadyAssigned, formerAdminClub, ambiguousClub]],
      );
      expect(memberships.rows).toHaveLength(2);
      expect(memberships.rows).toEqual(expect.arrayContaining([
        { club_id: repairable, user_id: creator.id, role: 'manager', is_active: true },
        { club_id: alreadyAssigned, user_id: otherUser.id, role: 'editor', is_active: false },
      ]));
      const audit = await client.query(
        `SELECT after_value FROM domain_audit_events
         WHERE club_id = $1 AND action = 'club.membership.assign'`,
        [repairable],
      );
      expect(audit.rows).toEqual([
        { after_value: { userId: creator.id, role: 'manager', source: 'club_creation_backfill' } },
      ]);
    });
  });
});
