import type { Pool, QueryResultRow } from 'pg';
import { defaultResultFormat, type ResultFormat, type ResultRuling } from '../domain/scoreRules.js';
import { aggregateTeamResults, type CompletedGame } from '../domain/teamResults.js';

export interface GamesFilter {
  limit: number;
  offset: number;
  clubId?: string;
  organizerClubId?: string;
  teamId?: string;
  seasonId?: string;
  competitionId?: string;
  competitionSeasonId?: string;
  ageGroupId?: string;
  homeAway?: 'home' | 'away';
  status?: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  from?: string;
  to?: string;
}

interface GameRow extends QueryResultRow {
  id: string;
  competition_season_id: string;
  season_id: string;
  season_label: string;
  competition_id: string;
  competition_name: string;
  sport_code: string;
  home_team_id: string | null;
  away_team_id: string | null;
  organizer_club_id: string;
  home_opponent_team_id: string | null;
  away_opponent_team_id: string | null;
  home_club_id: string | null;
  away_club_id: string | null;
  home_team_name: string;
  away_team_name: string;
  home_logo: string | null;
  away_logo: string | null;
  starts_at: Date;
  venue: string | null;
  status: string;
  home_score: number | null;
  away_score: number | null;
  went_overtime: boolean;
  result_format: ResultFormat | null;
  result_ruling: ResultRuling | null;
  shootout_home_score: number | null;
  shootout_away_score: number | null;
  notes: string | null;
  is_published: boolean;
}

const GAME_PARTICIPANTS = [
  'LEFT JOIN teams ht ON ht.id=g.home_team_id LEFT JOIN teams at ON at.id=g.away_team_id',
  'LEFT JOIN clubs hc ON hc.id=ht.club_id LEFT JOIN clubs ac ON ac.id=at.club_id',
].join(' ');
const PUBLIC_GAME = [
  'g.is_published',
  '(g.home_opponent_team_id IS NOT NULL OR (hc.is_published AND ht.is_active))',
  '(g.away_opponent_team_id IS NOT NULL OR (ac.is_published AND at.is_active))',
].join(' AND ');

const GAME_QUERY = [
  "SELECT g.id, g.competition_season_id, cs.season_id,",
  "s.label AS season_label, c.id AS competition_id, c.name AS competition_name,",
  "sp.code AS sport_code, g.home_team_id, g.away_team_id, g.organizer_club_id,",
  "ht.club_id AS home_club_id, at.club_id AS away_club_id,",
  "g.home_opponent_team_id, g.away_opponent_team_id,",
  "CASE WHEN g.home_opponent_team_id IS NOT NULL THEN g.home_opponent_label ELSE",
  "coalesce(ht.title_override, concat_ws(' ', hc.name, ha.label,",
  "nullif(ht.variant_code,''))) END AS home_team_name,",
  "CASE WHEN g.away_opponent_team_id IS NOT NULL THEN g.away_opponent_label ELSE",
  "coalesce(at.title_override, concat_ws(' ', ac.name, aa.label,",
  "nullif(at.variant_code,''))) END AS away_team_name,",
  "CASE WHEN hb.logo_mode = 'clear' THEN NULL",
  "WHEN hb.logo_mode = 'override' THEN hb.logo_url ELSE hcb.logo_url END AS home_logo,",
  "CASE WHEN ab.logo_mode = 'clear' THEN NULL",
  "WHEN ab.logo_mode = 'override' THEN ab.logo_url ELSE acb.logo_url END AS away_logo,",
  "g.starts_at, g.venue, g.status, g.home_score, g.away_score,",
  "g.went_overtime, g.notes, g.is_published, g.result_format, g.result_ruling, g.shootout_home_score, g.shootout_away_score",
  "FROM games g JOIN competition_seasons cs ON cs.id = g.competition_season_id",
  "JOIN competitions c ON c.id = cs.competition_id",
  "JOIN seasons s ON s.id = cs.season_id",
  "JOIN sport_types sp ON sp.id = c.sport_type_id",

  GAME_PARTICIPANTS,
  "LEFT JOIN age_groups ha ON ha.id=ht.age_group_id LEFT JOIN age_groups aa ON aa.id=at.age_group_id",
  "LEFT JOIN club_branding hcb ON hcb.club_id = hc.id",
  "LEFT JOIN club_branding acb ON acb.club_id = ac.id",
  "LEFT JOIN team_branding_overrides hb ON hb.team_id = ht.id",
  "LEFT JOIN team_branding_overrides ab ON ab.team_id = at.id",
].join(' ');

export function mapGame(row: GameRow, includePrivateOpponentIds = false) {
  return {
    id: row.id,
    competitionSeasonId: row.competition_season_id,
    seasonId: row.season_id,
    seasonLabel: row.season_label,
    competitionId: row.competition_id,
    competitionName: row.competition_name,
    sportCode: row.sport_code,
    organizerClubId: row.organizer_club_id,
    homeTeam: { id: row.home_team_id, clubId: row.home_club_id,
      name: row.home_team_name, logoUrl: row.home_logo },
    awayTeam: { id: row.away_team_id, clubId: row.away_club_id,
      name: row.away_team_name, logoUrl: row.away_logo },
    ...(includePrivateOpponentIds && row.home_opponent_team_id ? { homeOpponentTeamId: row.home_opponent_team_id } : {}),
    ...(includePrivateOpponentIds && row.away_opponent_team_id ? { awayOpponentTeamId: row.away_opponent_team_id } : {}),
    startsAt: row.starts_at.toISOString(),
    venue: row.venue,
    status: row.status,
    homeScore: row.home_score,
    awayScore: row.away_score,
    wentOvertime: row.went_overtime,
    resultFormat: row.result_format ?? defaultResultFormat(row.sport_code),
    ruling: row.result_ruling ?? null,
    shootout: row.shootout_home_score != null && row.shootout_away_score != null
      ? { homeScore: row.shootout_home_score, awayScore: row.shootout_away_score } : null,
    notes: !includePrivateOpponentIds && (row.home_opponent_team_id || row.away_opponent_team_id) ? null : row.notes,
    published: row.is_published,
  };
}

export function createGamesRepository(pool: Pick<Pool, 'query'>) {
  return {
    async listSeasons(sportCode?: string, asOf?: string) {
      const args: unknown[] = [];
      let where = 'TRUE';
      if (sportCode) {
        args.push(sportCode);
        where += ' AND sp.code = $' + args.length;
      }
      if (asOf) {
        args.push(asOf);
        where += ' AND s.starts_on <= $' + args.length + '::date AND s.ends_on > $' +
          args.length + '::date';
      }
      const result = await pool.query<{
        id: string; code: string; label: string; sport_code: string;
        starts_on: string; ends_on: string; timezone: string;
      }>("SELECT s.id, s.code, s.label, sp.code AS sport_code," +
        " s.starts_on::text, s.ends_on::text, s.timezone" +
        " FROM seasons s JOIN sport_types sp ON sp.id = s.sport_type_id WHERE " +
        where + " ORDER BY s.starts_on DESC, s.id", args);
      return result.rows.map((r) => ({
        id: r.id, code: r.code, label: r.label, sportCode: r.sport_code,
        startsOn: r.starts_on, endsOn: r.ends_on, timezone: r.timezone,
      }));
    },
    async listPhases(seasonId: string) {
      const result = await pool.query<{
        id: string; code: string; starts_on: string; ends_on: string;
      }>("SELECT id, code, starts_on::text, ends_on::text" +
        " FROM season_phases WHERE season_id = $1 ORDER BY starts_on, code", [seasonId]);
      return result.rows.map((r) => ({
        id: r.id, code: r.code, startsOn: r.starts_on, endsOn: r.ends_on,
      }));
    },
    async listCompetitions(seasonId?: string) {
      const query = "SELECT c.id, c.name, c.kind, s.code AS sport_code," +
        " c.federation_id, cs.id AS competition_season_id, cs.season_id," +
        " coalesce(cs.name,c.name) AS edition_name" +
        " FROM competitions c JOIN sport_types s ON s.id = c.sport_type_id" +
        " LEFT JOIN competition_seasons cs ON cs.competition_id = c.id" +
        (seasonId ? ' WHERE cs.season_id = $1' : '') +
        ' ORDER BY c.name, cs.id';
      const result = await pool.query<{
        id: string; name: string; kind: string; sport_code: string;
        federation_id: string | null; competition_season_id: string | null;
        season_id: string | null; edition_name: string | null;
      }>(query, seasonId ? [seasonId] : []);
      return result.rows.map((r) => ({
        id: r.id, name: r.name, kind: r.kind, sportCode: r.sport_code,
        federationId: r.federation_id,
        competitionSeasonId: r.competition_season_id,
        seasonId: r.season_id,
        editionName: r.edition_name,
      }));
    },
    async listEntries(competitionSeasonId: string, publishedOnly = true, viewerClubId?: string) {
      const result = await pool.query<{
        team_id: string; club_id: string; team_name: string;
        age_group_label: string;
      }>("SELECT te.team_id, t.club_id," +
        " coalesce(t.title_override, concat_ws(' ', c.name, a.label," +
        " nullif(t.variant_code, ''))) AS team_name, a.label AS age_group_label" +
        " FROM team_entries te JOIN teams t ON t.id = te.team_id" +
        " JOIN clubs c ON c.id = t.club_id JOIN age_groups a ON a.id = t.age_group_id" +
        " WHERE te.competition_season_id = $1" +
        (publishedOnly ? " AND c.is_published AND t.is_active" :
          viewerClubId ? " AND (c.id=$2 OR (c.is_published AND t.is_active))" : "") +
        " ORDER BY c.name, a.label, t.variant_code",
      viewerClubId && !publishedOnly ? [competitionSeasonId, viewerClubId] : [competitionSeasonId]);
      return result.rows.map((r) => ({
        teamId: r.team_id, clubId: r.club_id,
        teamName: r.team_name, ageGroupLabel: r.age_group_label,
      }));
    },
    async listOpponentEntries(editionId: string, ownerClubId: string) {
      const result = await pool.query<{
        team_id: string; club_name: string; team_name: string; active: boolean;
      }>(`
        SELECT t.id AS team_id, c.name AS club_name, t.name AS team_name,
          t.is_active AND c.is_active AS active
        FROM competition_opponent_entries e
        JOIN opponent_teams t ON t.id=e.opponent_team_id AND t.owner_club_id=e.owner_club_id
        JOIN opponent_clubs c ON c.id=t.opponent_club_id AND c.owner_club_id=t.owner_club_id
        WHERE e.competition_season_id=$1 AND e.owner_club_id=$2
        ORDER BY lower(c.name), lower(t.name), t.id
      `, [editionId, ownerClubId]);
      return result.rows.map((r) => ({
        teamId: r.team_id, clubName: r.club_name, teamName: r.team_name, active: r.active,
      }));
    },
    async listGames(filter: GamesFilter, publishedOnly = true) {
      const args: unknown[] = [];
      const where: string[] = publishedOnly
        ? [PUBLIC_GAME] : [];
      const add = (value: unknown, sql: (index: number) => string) => {
        args.push(value);
        where.push(sql(args.length));
      };
      if (filter.organizerClubId) add(filter.organizerClubId, (i) => 'g.organizer_club_id = $' + i);
      if (filter.clubId) add(filter.clubId, (i) =>
        '(ht.club_id = $' + i + ' OR at.club_id = $' + i + ')');
      if (filter.teamId) add(filter.teamId, (i) =>
        '(g.home_team_id = $' + i + ' OR g.away_team_id = $' + i + ')');
      if (filter.seasonId) add(filter.seasonId, (i) => 'cs.season_id = $' + i);
      if (filter.competitionId) add(filter.competitionId, (i) => 'c.id = 
      if (filter.ageGroupId) add(filter.ageGroupId, (i) =>
        '(ht.age_group_id = $' + i + ' OR at.age_group_id = $' + i + ')');
      if (filter.status) add(filter.status, (i) => 'g.status = $' + i);
      if (filter.from) add(filter.from, (i) => 'g.starts_at >= $' + i + '::timestamptz');
      if (filter.to) add(filter.to, (i) => 'g.starts_at < $' + i + '::timestamptz');
      if (filter.homeAway && filter.teamId) {
        add(filter.teamId, (i) => 'g.' + filter.homeAway + '_team_id = $' + i);
      }
      const limit = args.push(filter.limit);
      const offset = args.push(filter.offset);
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE ' + (where.join(' AND ') || 'TRUE') +
        ' ORDER BY g.starts_at DESC, g.id LIMIT $' + limit + ' OFFSET $' + offset,
        args,
      );
      return result.rows.map((row) => mapGame(row, !publishedOnly));
    },
    async getGame(id: string, publishedOnly = true) {
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE g.id = $1' +
          (publishedOnly ? ' AND ' + PUBLIC_GAME : ''),
        [id],
      );
      return result.rows[0] ? mapGame(result.rows[0], !publishedOnly) : null;
    },
    async getPeriods(gameId: string) {
      const result = await pool.query<{
        period_number: number; period_kind: 'regular' | 'overtime' | 'set';
        home_score: number; away_score: number;
      }>("SELECT period_number, period_kind, home_score, away_score" +
        " FROM game_period_scores WHERE game_id = $1 ORDER BY period_number", [gameId]);
      return result.rows.map((r) => ({
        number: r.period_number, kind: r.period_kind,
        homeScore: r.home_score, awayScore: r.away_score,
      }));
    },
    async getRosterPlayerScoring(teamId: string, clubId: string, seasonId: string, playerId: string, metric: 'points' | 'goals') {
      const result = await pool.query<{ points: Record<string, number> }>(`
        SELECT coalesce((
          SELECT jsonb_object_agg(v.game_id, v.value)
          FROM game_stat_values v
          JOIN games g ON g.id=v.game_id
          JOIN competition_seasons cs ON cs.id=g.competition_season_id
          WHERE v.team_id=$1 AND v.club_id=$2 AND cs.season_id=$3
            AND v.player_id=$4 AND v.metric_code=$5
        ), '{}'::jsonb) AS points
        FROM player_team_memberships m JOIN teams t ON t.id=m.team_id
        WHERE m.team_id=$1 AND t.club_id=$2 AND m.season_id=$3 AND m.player_id=$4
      `, [teamId, clubId, seasonId, playerId, metric]);
      return result.rows[0]?.points ?? null;
    },
    async getTeamStats(teamId: string, seasonId?: string, managedClubId?: string) {
      const args = [teamId];
      const visibility = managedClubId
        ? '(g.organizer_club_id = $' + args.push(managedClubId) + ' OR (' + PUBLIC_GAME + '))'
        : PUBLIC_GAME;
      const seasonSql = seasonId ? ' AND cs.season_id = $' + args.push(seasonId) : '';
      const result = await pool.query<{
        id: string; starts_at: Date; status: CompletedGame['status'];
        home_team_id: string | null; away_team_id: string | null;
        home_score: number | null; away_score: number | null; went_overtime: boolean;
        shootout_home_score: number | null; shootout_away_score: number | null;
      }>("SELECT g.id, g.starts_at, g.status, g.home_team_id, g.away_team_id," +
          " g.home_score, g.away_score, g.went_overtime, g.shootout_home_score, g.shootout_away_score" +
          ' FROM games g ' + GAME_PARTICIPANTS +
          ' JOIN competition_seasons cs ON cs.id = g.competition_season_id' +
          ' WHERE ' + visibility + " AND g.status = 'completed'" +
          " AND (g.home_team_id = $1 OR g.away_team_id = $1)" +
          seasonSql + ' ORDER BY g.starts_at DESC, g.id DESC', args);
      return aggregateTeamResults(result.rows.map((r) => ({
        id: r.id, startsAt: r.starts_at.toISOString(), status: r.status,
        homeTeamId: r.home_team_id, awayTeamId: r.away_team_id,
        homeScore: r.home_score, awayScore: r.away_score, wentOvertime: r.went_overtime,
        shootout: r.shootout_home_score != null && r.shootout_away_score != null
          ? { homeScore: r.shootout_home_score, awayScore: r.shootout_away_score } : null,
      })), teamId, 5, Boolean(managedClubId));
    },
  };
}
 + i);
      if (filter.competitionSeasonId) add(filter.competitionSeasonId, (i) => 'cs.id = 
      if (filter.ageGroupId) add(filter.ageGroupId, (i) =>
        '(ht.age_group_id = $' + i + ' OR at.age_group_id = $' + i + ')');
      if (filter.status) add(filter.status, (i) => 'g.status = $' + i);
      if (filter.from) add(filter.from, (i) => 'g.starts_at >= $' + i + '::timestamptz');
      if (filter.to) add(filter.to, (i) => 'g.starts_at < $' + i + '::timestamptz');
      if (filter.homeAway && filter.teamId) {
        add(filter.teamId, (i) => 'g.' + filter.homeAway + '_team_id = $' + i);
      }
      const limit = args.push(filter.limit);
      const offset = args.push(filter.offset);
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE ' + (where.join(' AND ') || 'TRUE') +
        ' ORDER BY g.starts_at DESC, g.id LIMIT $' + limit + ' OFFSET $' + offset,
        args,
      );
      return result.rows.map((row) => mapGame(row, !publishedOnly));
    },
    async getGame(id: string, publishedOnly = true) {
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE g.id = $1' +
          (publishedOnly ? ' AND ' + PUBLIC_GAME : ''),
        [id],
      );
      return result.rows[0] ? mapGame(result.rows[0], !publishedOnly) : null;
    },
    async getPeriods(gameId: string) {
      const result = await pool.query<{
        period_number: number; period_kind: 'regular' | 'overtime' | 'set';
        home_score: number; away_score: number;
      }>("SELECT period_number, period_kind, home_score, away_score" +
        " FROM game_period_scores WHERE game_id = $1 ORDER BY period_number", [gameId]);
      return result.rows.map((r) => ({
        number: r.period_number, kind: r.period_kind,
        homeScore: r.home_score, awayScore: r.away_score,
      }));
    },
    async getRosterPlayerScoring(teamId: string, clubId: string, seasonId: string, playerId: string, metric: 'points' | 'goals') {
      const result = await pool.query<{ points: Record<string, number> }>(`
        SELECT coalesce((
          SELECT jsonb_object_agg(v.game_id, v.value)
          FROM game_stat_values v
          JOIN games g ON g.id=v.game_id
          JOIN competition_seasons cs ON cs.id=g.competition_season_id
          WHERE v.team_id=$1 AND v.club_id=$2 AND cs.season_id=$3
            AND v.player_id=$4 AND v.metric_code=$5
        ), '{}'::jsonb) AS points
        FROM player_team_memberships m JOIN teams t ON t.id=m.team_id
        WHERE m.team_id=$1 AND t.club_id=$2 AND m.season_id=$3 AND m.player_id=$4
      `, [teamId, clubId, seasonId, playerId, metric]);
      return result.rows[0]?.points ?? null;
    },
    async getTeamStats(teamId: string, seasonId?: string, managedClubId?: string) {
      const args = [teamId];
      const visibility = managedClubId
        ? '(g.organizer_club_id = $' + args.push(managedClubId) + ' OR (' + PUBLIC_GAME + '))'
        : PUBLIC_GAME;
      const seasonSql = seasonId ? ' AND cs.season_id = $' + args.push(seasonId) : '';
      const result = await pool.query<{
        id: string; starts_at: Date; status: CompletedGame['status'];
        home_team_id: string | null; away_team_id: string | null;
        home_score: number | null; away_score: number | null; went_overtime: boolean;
        shootout_home_score: number | null; shootout_away_score: number | null;
      }>("SELECT g.id, g.starts_at, g.status, g.home_team_id, g.away_team_id," +
          " g.home_score, g.away_score, g.went_overtime, g.shootout_home_score, g.shootout_away_score" +
          ' FROM games g ' + GAME_PARTICIPANTS +
          ' JOIN competition_seasons cs ON cs.id = g.competition_season_id' +
          ' WHERE ' + visibility + " AND g.status = 'completed'" +
          " AND (g.home_team_id = $1 OR g.away_team_id = $1)" +
          seasonSql + ' ORDER BY g.starts_at DESC, g.id DESC', args);
      return aggregateTeamResults(result.rows.map((r) => ({
        id: r.id, startsAt: r.starts_at.toISOString(), status: r.status,
        homeTeamId: r.home_team_id, awayTeamId: r.away_team_id,
        homeScore: r.home_score, awayScore: r.away_score, wentOvertime: r.went_overtime,
        shootout: r.shootout_home_score != null && r.shootout_away_score != null
          ? { homeScore: r.shootout_home_score, awayScore: r.shootout_away_score } : null,
      })), teamId, 5, Boolean(managedClubId));
    },
  };
}
 + i);
      if (filter.ageGroupId) add(filter.ageGroupId, (i) =>
        '(ht.age_group_id = $' + i + ' OR at.age_group_id = $' + i + ')');
      if (filter.status) add(filter.status, (i) => 'g.status = $' + i);
      if (filter.from) add(filter.from, (i) => 'g.starts_at >= $' + i + '::timestamptz');
      if (filter.to) add(filter.to, (i) => 'g.starts_at < $' + i + '::timestamptz');
      if (filter.homeAway && filter.teamId) {
        add(filter.teamId, (i) => 'g.' + filter.homeAway + '_team_id = $' + i);
      }
      const limit = args.push(filter.limit);
      const offset = args.push(filter.offset);
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE ' + (where.join(' AND ') || 'TRUE') +
        ' ORDER BY g.starts_at DESC, g.id LIMIT $' + limit + ' OFFSET $' + offset,
        args,
      );
      return result.rows.map((row) => mapGame(row, !publishedOnly));
    },
    async getGame(id: string, publishedOnly = true) {
      const result = await pool.query<GameRow>(
        GAME_QUERY + ' WHERE g.id = $1' +
          (publishedOnly ? ' AND ' + PUBLIC_GAME : ''),
        [id],
      );
      return result.rows[0] ? mapGame(result.rows[0], !publishedOnly) : null;
    },
    async getPeriods(gameId: string) {
      const result = await pool.query<{
        period_number: number; period_kind: 'regular' | 'overtime' | 'set';
        home_score: number; away_score: number;
      }>("SELECT period_number, period_kind, home_score, away_score" +
        " FROM game_period_scores WHERE game_id = $1 ORDER BY period_number", [gameId]);
      return result.rows.map((r) => ({
        number: r.period_number, kind: r.period_kind,
        homeScore: r.home_score, awayScore: r.away_score,
      }));
    },
    async getRosterPlayerScoring(teamId: string, clubId: string, seasonId: string, playerId: string, metric: 'points' | 'goals') {
      const result = await pool.query<{ points: Record<string, number> }>(`
        SELECT coalesce((
          SELECT jsonb_object_agg(v.game_id, v.value)
          FROM game_stat_values v
          JOIN games g ON g.id=v.game_id
          JOIN competition_seasons cs ON cs.id=g.competition_season_id
          WHERE v.team_id=$1 AND v.club_id=$2 AND cs.season_id=$3
            AND v.player_id=$4 AND v.metric_code=$5
        ), '{}'::jsonb) AS points
        FROM player_team_memberships m JOIN teams t ON t.id=m.team_id
        WHERE m.team_id=$1 AND t.club_id=$2 AND m.season_id=$3 AND m.player_id=$4
      `, [teamId, clubId, seasonId, playerId, metric]);
      return result.rows[0]?.points ?? null;
    },
    async getTeamStats(teamId: string, seasonId?: string, managedClubId?: string) {
      const args = [teamId];
      const visibility = managedClubId
        ? '(g.organizer_club_id = $' + args.push(managedClubId) + ' OR (' + PUBLIC_GAME + '))'
        : PUBLIC_GAME;
      const seasonSql = seasonId ? ' AND cs.season_id = $' + args.push(seasonId) : '';
      const result = await pool.query<{
        id: string; starts_at: Date; status: CompletedGame['status'];
        home_team_id: string | null; away_team_id: string | null;
        home_score: number | null; away_score: number | null; went_overtime: boolean;
        shootout_home_score: number | null; shootout_away_score: number | null;
      }>("SELECT g.id, g.starts_at, g.status, g.home_team_id, g.away_team_id," +
          " g.home_score, g.away_score, g.went_overtime, g.shootout_home_score, g.shootout_away_score" +
          ' FROM games g ' + GAME_PARTICIPANTS +
          ' JOIN competition_seasons cs ON cs.id = g.competition_season_id' +
          ' WHERE ' + visibility + " AND g.status = 'completed'" +
          " AND (g.home_team_id = $1 OR g.away_team_id = $1)" +
          seasonSql + ' ORDER BY g.starts_at DESC, g.id DESC', args);
      return aggregateTeamResults(result.rows.map((r) => ({
        id: r.id, startsAt: r.starts_at.toISOString(), status: r.status,
        homeTeamId: r.home_team_id, awayTeamId: r.away_team_id,
        homeScore: r.home_score, awayScore: r.away_score, wentOvertime: r.went_overtime,
        shootout: r.shootout_home_score != null && r.shootout_away_score != null
          ? { homeScore: r.shootout_home_score, awayScore: r.shootout_away_score } : null,
      })), teamId, 5, Boolean(managedClubId));
    },
  };
}
