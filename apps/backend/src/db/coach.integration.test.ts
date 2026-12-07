import pg from 'pg';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createCoachService } from '../services/coachesService.js';
import type { Actor } from '../authorization/policy.js';

let pool: pg.Pool;
let clubId: string;
let otherClubId: string;
let ageId: string;
let seasonId: string;
let teamId: string;
let otherTeamId: string;
let manager: Actor;
let outsider: Actor;
let coachId: string;

beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const sport = (await pool.query<{ id: string }>(
    "SELECT id FROM sport_types WHERE code='basketball'")).rows[0].id;
  clubId = (await pool.query<{ id: string }>(
    'INSERT INTO clubs (sport_type_id,name) VALUES ($1,$2) RETURNING id',
    [sport, 'Coach Test'])).rows[0].id;
  otherClubId = (await pool.query<{ id: string }>(
    'INSERT INTO clubs (sport_type_id,name) VALUES ($1,$2) RETURNING id',
    [sport, 'Coach Other'])).rows[0].id;
  ageId = (await pool.query<{ id: string }>(
    'INSERT INTO age_groups (sport_type_id,code,label) VALUES ($1,$2,$3) RETURNING id',
    [sport, crypto.randomUUID(), 'U16'])).rows[0].id;
  seasonId = (await pool.query<{ id: string }>(
    'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) ' +
    'VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [sport, crypto.randomUUID(), '2026/27', '2026-07-01', '2027-07-01'])).rows[0].id;
  teamId = (await pool.query<{ id: string }>(
    'INSERT INTO teams (club_id,age_group_id,variant_code) VALUES ($1,$2,$3) RETURNING id',
    [clubId, ageId, 'Pride'])).rows[0].id;
  otherTeamId = (await pool.query<{ id: string }>(
    'INSERT INTO teams (club_id,age_group_id,variant_code) VALUES ($1,$2,$3) RETURNING id',
    [otherClubId, ageId, 'Roar'])).rows[0].id;
  const u = await pool.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
  const o = await pool.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
  manager = { id: u.rows[0].id, systemAdmin: false };
  outsider = { id: o.rows[0].id, systemAdmin: false };
  await pool.query(
    "INSERT INTO club_staff_memberships (club_id,user_id,role) VALUES ($1,$2,'manager')",
    [clubId, manager.id]);
});
afterAll(async () => {
  if (!pool) return;
  if (coachId) {
    await pool.query('DELETE FROM coach_team_roles WHERE coach_id=$1', [coachId]);
    await pool.query('DELETE FROM domain_audit_events WHERE resource_id=$1', [coachId]);
    await pool.query('DELETE FROM coaches WHERE id=$1', [coachId]);
  }
  if (teamId) await pool.query('DELETE FROM teams WHERE id=ANY($1::uuid[])',
    [[teamId, otherTeamId]]);
  if (clubId) await pool.query('DELETE FROM clubs WHERE id=ANY($1::uuid[])',
    [[clubId, otherClubId]]);
  if (ageId) await pool.query('DELETE FROM age_groups WHERE id=$1', [ageId]);
  if (seasonId) await pool.query('DELETE FROM seasons WHERE id=$1', [seasonId]);
  for (const actor of [manager, outsider]) {
    if (actor) await pool.query('DELETE FROM app_users WHERE id=$1', [actor.id]);
  }
  await pool.end();
});

describe('coach profiles and season roles', () => {
  const memberships = {
    async getMembership(userId: string, forClubId: string) {
      const r = await pool.query<{ role: 'manager' | 'editor' }>(
        'SELECT role FROM club_staff_memberships ' +
        'WHERE club_id=$1 AND user_id=$2 AND is_active', [forClubId, userId],
      );
      return r.rows[0] ? { clubId: forClubId, role: r.rows[0].role } : null;
    },
  };
  it('enforces club boundaries and only publishes explicit public projections', async () => {
    const service = createCoachService(pool, memberships);
    const draft = {
      firstName: 'Chris', lastName: 'Coach', portraitUrl: null,
      email: 'private@example.org', phone: '1000', biography: 'Example',
      published: false,
    };
    await expect(service.create(outsider, clubId, draft))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
    const coach = await service.create(manager, clubId, draft);
    coachId = coach.id;
    expect(await service.listPublic(clubId)).toEqual([]);
    expect(await service.listPrivate(manager, clubId)).toMatchObject([
      { id: coachId, email: 'private@example.org' },
    ]);
    await expect(service.listPrivate(outsider, clubId))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
    await expect(service.addRole(outsider, coachId, teamId, seasonId, 'Head Coach'))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
    expect(await service.addRole(manager, coachId, otherTeamId, seasonId, 'Head Coach'))
      .toBe(false);
    expect(await service.addRole(manager, coachId, teamId, seasonId, 'Head Coach'))
      .toBe(true);
    expect(await service.listRoles(coachId, false)).toMatchObject([
      { teamId, seasonId, role: 'Head Coach' },
    ]);
    await pool.query('UPDATE clubs SET is_published=true WHERE id=$1', [clubId]);
    await service.update(manager, coachId, { ...draft, published: true });
    const visible = await service.listPublic(clubId);
    expect(visible[0]).not.toHaveProperty('email');
    expect(visible[0]).toMatchObject({ id: coachId, firstName: 'Chris' });
  });
});
