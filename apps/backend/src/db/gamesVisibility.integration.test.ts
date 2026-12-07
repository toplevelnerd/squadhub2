import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGamesRepository } from '../repositories/gamesRepository.js';

let pool: pg.Pool;
beforeAll(() => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
afterAll(async () => { await pool?.end(); });

describe('competition and game publication boundaries', () => {
  it('hides unpublished opponents and their results while preserving scoped maintenance', async () => {
    const client: PoolClient = await pool.connect();
    try {
      await client.query('BEGIN');
      const sport = (await client.query<{ id: string }>(
        "SELECT id FROM sport_types WHERE code='basketball'")).rows[0].id;
      const seasonId = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) ' +
        'VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [sport, crypto.randomUUID(), '2026/27', '2026-07-01', '2027-07-01'])).rows[0].id;
      const compId = (await client.query<{ id: string }>(
        "INSERT INTO competitions (sport_type_id,name,kind) VALUES ($1,'League','league') " +
        'RETURNING id', [sport])).rows[0].id;
      const editionId = (await client.query<{ id: string }>(
        'INSERT INTO competition_seasons (competition_id,season_id) ' +
        'VALUES ($1,$2) RETURNING id', [compId, seasonId])).rows[0].id;
      const homeId = (await client.query<{ id: string }>(
        'INSERT INTO clubs (sport_type_id,name,is_published) VALUES ($1,$2,true) RETURNING id',
        [sport, 'Published'])).rows[0].id;
      const awayId = (await client.query<{ id: string }>(
        'INSERT INTO clubs (sport_type_id,name,is_published) VALUES ($1,$2,false) RETURNING id',
        [sport, 'Unpublished'])).rows[0].id;
      const groupId = (await client.query<{ id: string }>(
        'INSERT INTO age_groups (sport_type_id,code,label) VALUES ($1,$2,$3) RETURNING id',
        [sport, crypto.randomUUID(), 'U16'])).rows[0].id;
      const createTeam = async (clubId: string, name: string) =>
        (await client.query<{ id: string }>(
          'INSERT INTO teams (club_id,age_group_id,variant_code) ' +
          'VALUES ($1,$2,$3) RETURNING id', [clubId, groupId, name])).rows[0].id;
      const homeTeamId = await createTeam(homeId, 'Pride');
      const awayTeamId = await createTeam(awayId, 'Roar');
      await client.query('INSERT INTO team_entries (competition_season_id,team_id) ' +
        'VALUES ($1,$2),($1,$3)', [editionId, homeTeamId, awayTeamId]);
      await client.query(
        'INSERT INTO games (competition_season_id,home_team_id,away_team_id,' +
        'organizer_club_id,starts_at,status,home_score,away_score,is_published) ' +
        "VALUES ($1,$2,$3,$4,$5,'completed',66,52,true)",
        [editionId, homeTeamId, awayTeamId, homeId, '2026-10-18T15:00:00Z'],
      );
      const reader = createGamesRepository(client);
      expect(await reader.listGames({ limit: 100, offset: 0 })).toEqual([]);
      expect(await reader.listEntries(editionId)).toEqual([
        expect.objectContaining({ teamId: homeTeamId }),
      ]);
      expect(await reader.listEntries(editionId, false, homeId)).toEqual([
        expect.objectContaining({ teamId: homeTeamId }),
      ]);
      expect((await reader.getTeamStats(homeTeamId)).overall.played).toBe(0);

      await client.query('UPDATE clubs SET is_published=true WHERE id=$1', [awayId]);
      const games = await reader.listGames({ limit: 100, offset: 0 });
      expect(games).toMatchObject([
        { homeTeam: { id: homeTeamId }, awayTeam: { id: awayTeamId } },
      ]);
      expect(await reader.listEntries(editionId)).toHaveLength(2);
      expect((await reader.getTeamStats(homeTeamId)).overall).toMatchObject({
        played: 1, wins: 1, scored: 66, conceded: 52,
      });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
