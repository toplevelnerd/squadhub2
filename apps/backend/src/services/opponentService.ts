import type { Pool } from 'pg';

type Opponent = { id: string; name: string; active: boolean };
type OpponentTeam = Opponent & { opponentClubId: string };

export function createOpponentService(pool: Pick<Pool, 'query'>) {
  return {
    async list(owner: string) {
      const clubs = await pool.query<Opponent>(
        'SELECT id,name,is_active AS active FROM opponent_clubs WHERE owner_club_id=$1 ORDER BY lower(name),id', [owner]);
      const teams = await pool.query<OpponentTeam>(
        'SELECT id,name,is_active AS active,opponent_club_id AS "opponentClubId" ' +
        'FROM opponent_teams WHERE owner_club_id=$1 ORDER BY lower(name),id', [owner]);
      const byClub = new Map<string, OpponentTeam[]>();
      for (const team of teams.rows) {
        const members = byClub.get(team.opponentClubId) ?? [];
        members.push(team);
        byClub.set(team.opponentClubId, members);
      }
      return clubs.rows.map((club) => ({ ...club, teams: byClub.get(club.id) ?? [] }));
    },
    async create(owner: string, opponent: string | null, name: string) {
      const result = opponent
        ? await pool.query<Opponent>(
          'INSERT INTO opponent_teams(owner_club_id,opponent_club_id,name) ' +
          'SELECT owner_club_id,id,$3 FROM opponent_clubs WHERE owner_club_id=$1 AND id=$2 AND is_active ' +
          'RETURNING id,name,is_active AS active', [owner, opponent, name])
        : await pool.query<Opponent>(
          'INSERT INTO opponent_clubs(owner_club_id,name) ' +
          'SELECT id,$2 FROM clubs WHERE id=$1 RETURNING id,name,is_active AS active', [owner, name]);
      return result.rows[0];
    },
    async update(owner: string, opponent: string | null, id: string, input: { name: string; active: boolean }) {
      const result = opponent
        ? await pool.query<Opponent>(
          'UPDATE opponent_teams SET name=$4,is_active=$5 ' +
          'WHERE owner_club_id=$1 AND opponent_club_id=$2 AND id=$3 RETURNING id,name,is_active AS active',
          [owner, opponent, id, input.name, input.active])
        : await pool.query<Opponent>(
          'UPDATE opponent_clubs SET name=$3,is_active=$4 WHERE owner_club_id=$1 AND id=$2 ' +
          'RETURNING id,name,is_active AS active', [owner, id, input.name, input.active]);
      return result.rows[0];
    },
  };
}
