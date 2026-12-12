import type { Pool } from 'pg';

export function teamPhotoRepository(pool: Pick<Pool, 'query'>, kind: 'team' | 'opponent') {
  const table = kind === 'team' ? 'teams' : 'opponent_teams';
  const owner = kind === 'team' ? 'club_id' : 'owner_club_id';
  const scope = `WHERE ${owner} = $1 AND id = $2`;
  return {
    async get(clubId: string, teamId: string) {
      const result = await pool.query<{ photo: string | null }>(
        `SELECT photo_data AS photo FROM ${table} ${scope}`, [clubId, teamId]);
      return result.rows[0];
    },
    async set(clubId: string, teamId: string, photo: string | null) {
      const result = await pool.query(`UPDATE ${table} SET photo_data = $3 ${scope}`, [clubId, teamId, photo]);
      return result.rowCount === 1;
    },
  };
}
