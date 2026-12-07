import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pool: pg.Pool;

beforeAll(() => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
afterAll(async () => { await pool?.end(); });

async function isolated(work: (client: PoolClient, sport: string) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const s = await client.query<{ id: string }>(
      "SELECT id FROM sport_types WHERE code = 'basketball'");
    await work(client, s.rows[0].id);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
async function insertId(client: PoolClient, sql: string, values: unknown[]) {
  const { rows } = await client.query<{ id: string }>(sql + ' RETURNING id', values);
  return rows[0].id;
}
async function setup(client: PoolClient, sport: string) {
  const season = await insertId(client,
    'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,$3,$4,$5)',
    [sport, 'season-' + crypto.randomUUID(), '2026/27', '2026-07-01', '2027-07-01']);
  const competition = await insertId(client,
    'INSERT INTO competitions (sport_type_id,name,kind) VALUES ($1,$2,$3)',
    [sport, 'League', 'league']);
  const edition = await insertId(client,
    'INSERT INTO competition_seasons (competition_id,season_id) VALUES ($1,$2)',
    [competition, season]);
  return { season, competition, edition };
}
async function team(client: PoolClient, sport: string, name: string) {
  const club = await insertId(client,
    'INSERT INTO clubs (sport_type_id,name) VALUES ($1,$2)',
    [sport, name]);
  const age = await insertId(client,
    'INSERT INTO age_groups (sport_type_id,code,label) VALUES ($1,$2,$3)',
    [sport, 'u-' + crypto.randomUUID(), 'U16']);
  const teamId = await insertId(client,
    'INSERT INTO teams (club_id,age_group_id,variant_code) VALUES ($1,$2,$3)',
    [club, age, name]);
  return { club, teamId };
}

describe('season/competition/game schema integrity', () => {
  it('keeps phases nonoverlapping and within an explicit season', async () => {
    await isolated(async (client, sport) => {
      const { season } = await setup(client, sport);
      await client.query(
        "INSERT INTO season_phases (season_id,code,starts_on,ends_on) VALUES ($1,'pre',$2,$3)",
        [season, '2026-07-01', '2026-09-01'],
      );
      await client.query(
        "INSERT INTO season_phases (season_id,code,starts_on,ends_on) VALUES ($1,'regular',$2,$3)",
        [season, '2026-09-01', '2027-05-01'],
      );
      await client.query('SAVEPOINT overlap');
      await expect(client.query(
        "INSERT INTO season_phases (season_id,code,starts_on,ends_on) VALUES ($1,'post',$2,$3)",
        [season, '2027-04-01', '2027-08-01'],
      )).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT overlap');
      await client.query('SAVEPOINT overlap2');
      await expect(client.query(
        "INSERT INTO season_phases (season_id,code,starts_on,ends_on) VALUES ($1,'post',$2,$3)",
        [season, '2027-04-01', '2027-06-01'],
      )).rejects.toMatchObject({ code: '23P01' });
      await client.query('ROLLBACK TO SAVEPOINT overlap2');
    });
  });

  it('allows one team to enter both league and cup without duplicating it', async () => {
    await isolated(async (client, sport) => {
      const { season, edition } = await setup(client, sport);
      const cup = await insertId(client,
        'INSERT INTO competitions (sport_type_id,name,kind) VALUES ($1,$2,$3)',
        [sport, 'Cup', 'cup']);
      const cupEdition = await insertId(client,
        'INSERT INTO competition_seasons (competition_id,season_id) VALUES ($1,$2)',
        [cup, season]);
      const a = await team(client, sport, 'Pride');
      const b = await team(client, sport, 'Roar');
      const entries = 'INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2)';
      await client.query(entries, [edition, a.teamId]);
      await client.query(entries, [edition, b.teamId]);
      await client.query(entries, [cupEdition, a.teamId]);
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM team_entries WHERE team_id=$1', [a.teamId],
      );
      expect(count.rows[0].count).toBe('2');
      const game = await insertId(client,
        "INSERT INTO games (competition_season_id,home_team_id,away_team_id," +
          "organizer_club_id,starts_at) VALUES ($1,$2,$3,$4,$5)",
        [edition, a.teamId, b.teamId, a.club, '2026-10-03T18:00:00Z']);
      expect(game).toMatch(/^[a-f0-9-]{36}$/);

      await client.query('SAVEPOINT no_duplicate');
      await expect(client.query(entries, [edition, a.teamId]))
        .rejects.toMatchObject({ code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT no_duplicate');

      await client.query('SAVEPOINT missing_entry');
      await expect(client.query(
        "INSERT INTO games (competition_season_id,home_team_id,away_team_id," +
          "organizer_club_id,starts_at) VALUES ($1,$2,$3,$4,$5)",
        [cupEdition, a.teamId, b.teamId, a.club, '2026-10-04T18:00:00Z'],
      )).rejects.toMatchObject({ code: '23503' });
      await client.query('ROLLBACK TO SAVEPOINT missing_entry');

      await client.query('SAVEPOINT organizer');
      await expect(client.query(
        "INSERT INTO games (competition_season_id,home_team_id,away_team_id," +
          "organizer_club_id,starts_at) VALUES ($1,$2,$3,$4,$5)",
        [edition, a.teamId, b.teamId, b.club, '2026-10-04T18:00:00Z'],
      )).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT organizer');

      await client.query('SAVEPOINT score');
      await expect(client.query(
        "UPDATE games SET status='completed', home_score=42 WHERE id=$1", [game],
      )).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT score');
    });
  });

  it('rejects an entry for a team from a different sport', async () => {
    await isolated(async (client, basketball) => {
      const { edition } = await setup(client, basketball);
      const sport = await client.query<{ id: string }>(
        "SELECT id FROM sport_types WHERE code='soccer'",
      );
      const foreign = await team(client, sport.rows[0].id, 'Different Sport');
      await expect(client.query(
        'INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2)',
        [edition, foreign.teamId],
      )).rejects.toMatchObject({ code: '23514' });
    });
  });
});
