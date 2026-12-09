import type { Pool } from 'pg';

type Opponent = { id: string; name: string; active: boolean };
type OpponentTeam = Opponent & { opponentClubId: string; ageGroupId: string | null; ageGroupLabel: string | null; federationId: string | null; federationName: string | null };

export function createOpponentService(pool: Pick<Pool, 'query'>) {
  return {
    async list(owner: string) {
      const clubs = await pool.query<Opponent>(
        'SELECT id,name,is_active AS active FROM opponent_clubs WHERE owner_club_id=$1 ORDER BY lower(name),id', [owner]);
      const teams = await pool.query<OpponentTeam>(
        'SELECT t.id,t.name,t.is_active AS active,t.opponent_club_id AS "opponentClubId", ' +
        't.age_group_id AS "ageGroupId", a.label AS "ageGroupLabel", a.federation_id AS "federationId", f.name AS "federationName" ' +
        'FROM opponent_teams t LEFT JOIN age_groups a ON a.id=t.age_group_id ' +
        'LEFT JOIN federations f ON f.id=a.federation_id WHERE t.owner_club_id=$1 ORDER BY lower(t.name),t.id', [owner]);
      const byClub = new Map<string, OpponentTeam[]>();
      for (const team of teams.rows) {
        const members = byClub.get(team.opponentClubId) ?? [];
        members.push(team);
        byClub.set(team.opponentClubId, members);
      }
      return clubs.rows.map((club) => ({ ...club, teams: byClub.get(club.id) ?? [] }));
    },
    async create(owner: string, opponent: string | null, name: string, ageGroupId?: string | null) {
      if (opponent) {
        const group = await pool.query('SELECT id FROM age_groups WHERE id=$1 AND federation_id IS NOT NULL AND is_active', [ageGroupId]);
        if (!group.rowCount) throw Object.assign(new Error('Official federation age group required'), { code: '23514' });
      }
      const result = opponent
        ? await pool.query<Opponent>(
          'INSERT INTO opponent_teams(owner_club_id,opponent_club_id,name,age_group_id) ' +
          'SELECT owner_club_id,id,$3,$4 FROM opponent_clubs WHERE owner_club_id=$1 AND id=$2 AND is_active ' +
          'RETURNING id,name,is_active AS active,age_group_id AS "ageGroupId"', [owner, opponent, name, ageGroupId ?? null])
        : await pool.query<Opponent>(
          'INSERT INTO opponent_clubs(owner_club_id,name) ' +
          'SELECT id,$2 FROM clubs WHERE id=$1 RETURNING id,name,is_active AS active', [owner, name]);
      return result.rows[0];
    },
    async update(owner: string, opponent: string | null, id: string, input: { name: string; active: boolean; ageGroupId?: string | null }) {
      if (opponent && input.ageGroupId) {
        const group = await pool.query('SELECT id FROM age_groups WHERE id=$1 AND ((federation_id IS NOT NULL AND is_active) OR id IN ' +
          '(SELECT age_group_id FROM opponent_teams WHERE id=$2 AND owner_club_id=$3 AND opponent_club_id=$4))',
        [input.ageGroupId, id, owner, opponent]);
        if (!group.rowCount) throw Object.assign(new Error('Official federation age group required'), { code: '23514' });
      }
      const result = opponent
        ? await pool.query<Opponent>(
          'UPDATE opponent_teams SET name=$4,is_active=$5, ' +
          'age_group_id=CASE WHEN $6::boolean THEN $7::uuid ELSE age_group_id END ' +
          'WHERE owner_club_id=$1 AND opponent_club_id=$2 AND id=$3 ' +
          'RETURNING id,name,is_active AS active,age_group_id AS "ageGroupId"',
          [owner, opponent, id, input.name, input.active, input.ageGroupId !== undefined, input.ageGroupId ?? null])
        : await pool.query<Opponent>(
          'UPDATE opponent_clubs SET name=$3,is_active=$4 WHERE owner_club_id=$1 AND id=$2 ' +
          'RETURNING id,name,is_active AS active', [owner, id, input.name, input.active]);
      return result.rows[0];
    },
  };
}
