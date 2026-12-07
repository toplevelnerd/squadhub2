import type { Pool } from 'pg';

export interface PlayerPublic {
  id: string;
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  biography: string | null;
  homeClubId: string;
}
export interface PlayerPrivate extends PlayerPublic {
  birthDate: string | null;
  nationality: string | null;
  email: string | null;
  phone: string | null;
  published: boolean;
}

interface PlayerRow {
  id: string; first_name: string; last_name: string; portrait_url: string | null;
  biography: string | null; birth_date: string | null; nationality: string | null;
  email: string | null; phone: string | null; is_published: boolean;
  home_club_id: string;
}
const PLAYER_FROM = [
  'FROM players p',
  'JOIN player_home_club_periods h ON h.player_id=p.id',
  '  AND h.valid_from<=CURRENT_DATE AND (h.valid_to IS NULL OR h.valid_to>CURRENT_DATE)',
  'JOIN clubs c ON c.id=h.club_id',
].join(' ');
const PLAYER_FIELDS = [
  'SELECT p.id, p.first_name, p.last_name, p.portrait_url, p.biography,',
  'p.birth_date::text, p.nationality, p.email, p.phone, p.is_published,',
  'h.club_id AS home_club_id',
].join(' ');
function publicDto(r: PlayerRow): PlayerPublic {
  return {
    id: r.id, firstName: r.first_name, lastName: r.last_name,
    portraitUrl: r.portrait_url, biography: r.biography, homeClubId: r.home_club_id,
  };
}
function privateDto(r: PlayerRow): PlayerPrivate {
  return {
    ...publicDto(r), birthDate: r.birth_date, nationality: r.nationality,
    email: r.email, phone: r.phone, published: r.is_published,
  };
}

export function createPlayersRepository(pool: Pick<Pool, 'query'>) {
  return {
    async listPublic(homeClubId: string, limit: number, offset: number) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE h.club_id=$1 AND p.is_published AND c.is_published ' +
        'ORDER BY lower(p.last_name), lower(p.first_name), p.id LIMIT $2 OFFSET $3',
        [homeClubId, limit, offset],
      );
      return result.rows.map(publicDto);
    },
    async getPublic(id: string) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE p.id=$1 AND p.is_published AND c.is_published', [id],
      );
      return result.rows[0] ? publicDto(result.rows[0]) : null;
    },
    async listPrivate(homeClubId: string, limit: number, offset: number) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM +
        ' WHERE h.club_id=$1 ' +
        'ORDER BY lower(p.last_name), lower(p.first_name), p.id LIMIT $2 OFFSET $3',
        [homeClubId, limit, offset],
      );
      return result.rows.map(privateDto);
    },
    async getPrivate(id: string) {
      const result = await pool.query<PlayerRow>(
        PLAYER_FIELDS + ' ' + PLAYER_FROM + ' WHERE p.id=$1', [id],
      );
      return result.rows[0] ? privateDto(result.rows[0]) : null;
    },
    async listHomeHistory(playerId: string) {
      const result = await pool.query<{
        club_id: string; name: string; valid_from: string; valid_to: string | null;
      }>(
        'SELECT h.club_id, c.name, h.valid_from::text, h.valid_to::text ' +
        'FROM player_home_club_periods h JOIN clubs c ON c.id=h.club_id ' +
        'WHERE h.player_id=$1 ORDER BY h.valid_from', [playerId],
      );
      return result.rows.map((r) => ({
        clubId: r.club_id, clubName: r.name, validFrom: r.valid_from, validTo: r.valid_to,
      }));
    },
    async listRoster(teamId: string, seasonId: string, publishedOnly: boolean) {
      const result = await pool.query<{
        player_id: string; first_name: string; last_name: string; portrait_url: string | null;
        jersey_number: number | null; position: string | null; is_primary: boolean;
        is_published: boolean;
      }>(
        'SELECT p.id AS player_id, p.first_name, p.last_name, p.portrait_url, ' +
        'm.jersey_number, m.position, m.is_primary, p.is_published ' +
        'FROM player_team_memberships m JOIN players p ON p.id=m.player_id ' +
        'JOIN teams t ON t.id=m.team_id JOIN clubs c ON c.id=t.club_id ' +
        'WHERE m.team_id=$1 AND m.season_id=$2 ' +
        (publishedOnly ? 'AND p.is_published AND c.is_published AND t.is_active ' : '') +
        'ORDER BY m.jersey_number NULLS LAST, lower(p.last_name), p.id',
        [teamId, seasonId],
      );
      return result.rows.map((r) => ({
        playerId: r.player_id, firstName: r.first_name, lastName: r.last_name,
        portraitUrl: r.portrait_url, jerseyNumber: r.jersey_number,
        position: r.position, primary: r.is_primary,
      }));
    },
    async listMemberships(playerId: string) {
      const result = await pool.query<{
        season_id: string; team_id: string; club_id: string;
        jersey_number: number | null; position: string | null; is_primary: boolean;
      }>(
        'SELECT m.season_id, m.team_id, t.club_id, m.jersey_number, m.position, m.is_primary ' +
        'FROM player_team_memberships m JOIN teams t ON t.id=m.team_id ' +
        'WHERE m.player_id=$1 ORDER BY m.season_id, m.is_primary DESC, t.club_id',
        [playerId],
      );
      return result.rows.map((r) => ({
        seasonId: r.season_id, teamId: r.team_id, clubId: r.club_id,
        jerseyNumber: r.jersey_number, position: r.position, primary: r.is_primary,
      }));
    },
  };
}
