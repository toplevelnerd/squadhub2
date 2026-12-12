import Fastify from 'fastify';
import { registerOpponentRoutes } from '../opponentRoutes.js';
import { AuthorizationError } from '../authorization/policy.js';
import pg, { type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayerStatisticsRepository } from '../repositories/playerStatisticsRepository.js';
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
      const federationId = (await client.query<{ id: string }>(
        "INSERT INTO federations(sport_type_id,code,name) VALUES ($1,$2,'Test Federation') RETURNING id",
        [sport, crypto.randomUUID()])).rows[0].id;
      const groupId = (await client.query<{ id: string }>(
        'INSERT INTO age_groups (sport_type_id,code,label,federation_id) VALUES ($1,$2,$3,$4) RETURNING id',
        [sport, crypto.randomUUID(), 'U16', federationId])).rows[0].id;
      const createTeam = async (clubId: string, name: string) =>
        (await client.query<{ id: string }>(
          'INSERT INTO teams (club_id,age_group_id,variant_code) ' +
          'VALUES ($1,$2,$3) RETURNING id', [clubId, groupId, name])).rows[0].id;
      const homeTeamId = await createTeam(homeId, 'Pride');
      const awayTeamId = await createTeam(awayId, 'Roar');
      await client.query('INSERT INTO team_entries (competition_season_id,team_id) ' +
        'VALUES ($1,$2),($1,$3)', [editionId, homeTeamId, awayTeamId]);
      const fixtureResult = await client.query<{ id: string }>(
        'INSERT INTO games (competition_season_id,home_team_id,away_team_id,' +
        'organizer_club_id,starts_at,status,home_score,away_score,is_published) ' +
        "VALUES ($1,$2,$3,$4,$5,'completed',66,52,true) RETURNING id",
        [editionId, homeTeamId, awayTeamId, homeId, '2026-10-18T15:00:00Z'],
      );
      const reader = createGamesRepository(client);
      const createEdition = async (competition: string, season: string) => {
        const id = (await client.query<{ id: string }>(
          'INSERT INTO competition_seasons (competition_id,season_id) VALUES ($1,$2) RETURNING id',
          [competition, season])).rows[0].id;
        await client.query('INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2),($1,$3)',
          [id, homeTeamId, awayTeamId]);
        return id;
      };
      const otherCompetitionId = (await client.query<{ id: string }>(
        "INSERT INTO competitions (sport_type_id,name,kind) VALUES ($1,'Cup','cup') RETURNING id",
        [sport])).rows[0].id;
      const nextSeasonId = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [sport, crypto.randomUUID(), '2027/28', '2027-07-01', '2028-07-01'])).rows[0].id;
      const otherEdition = await createEdition(otherCompetitionId, seasonId);
      const futureEdition = await createEdition(compId, nextSeasonId);
      const otherFixtures = (await client.query<{ id: string }>(
        'INSERT INTO games (competition_season_id,home_team_id,away_team_id,organizer_club_id,starts_at) ' +
        'VALUES ($1,$2,$3,$4,$5),($6,$2,$3,$4,$7) RETURNING id',
        [otherEdition, homeTeamId, awayTeamId, homeId, '2026-11-01T15:00:00Z',
          futureEdition, '2027-11-01T15:00:00Z'])).rows.map(({ id }) => id);
      const scope = { clubId: homeId, organizerClubId: homeId, competitionId: compId, seasonId, limit: 1, offset: 0 };
      await client.query(
        "INSERT INTO game_period_scores(game_id,period_number,period_kind,home_score,away_score) VALUES " +
        "($1,2,'regular',21,20),($1,1,'regular',18,0)", [fixtureResult.rows[0].id]);
      expect(await reader.listGames(scope, false)).toMatchObject([{ id: fixtureResult.rows[0].id, periods: [
        { number: 1, kind: 'regular', homeScore: 18, awayScore: 0 },
        { number: 2, kind: 'regular', homeScore: 21, awayScore: 20 },
      ] }]);
      expect((await reader.listGames({ ...scope, competitionId: otherCompetitionId }, false)).map((game) => game.id))
        .toEqual([otherFixtures[0]]);
      expect((await reader.listGames({ ...scope, seasonId: nextSeasonId }, false)).map((game) => game.id))
        .toEqual([otherFixtures[1]]);
      expect(await reader.listGames({ ...scope, organizerClubId: awayId }, false)).toEqual([]);
      expect(await reader.listGames({ ...scope, competitionId: otherCompetitionId })).toEqual([]);
      await client.query('DELETE FROM games WHERE id = ANY($1::uuid[])', [otherFixtures]);
      expect(await reader.listGames({ limit: 100, offset: 0 })).toEqual([]);
      expect(await reader.listEntries(editionId)).toEqual([
        expect.objectContaining({ teamId: homeTeamId }),
      ]);
      expect(await reader.listEntries(editionId, false, homeId)).toEqual([
        expect.objectContaining({ teamId: homeTeamId }),
      ]);
      expect((await reader.getTeamStats(homeTeamId)).overall.played).toBe(0);
      expect((await reader.getTeamStats(homeTeamId, seasonId, homeId)).scoring).toMatchObject({
        win: { played: 1, forPerGame: 66, againstPerGame: 52 },
      });
      expect((await reader.getTeamStats(awayTeamId, seasonId, awayId)).recent).toEqual([]);
      expect((await reader.getTeamStats(homeTeamId, crypto.randomUUID(), homeId)).recent).toEqual([]);

      await client.query('UPDATE clubs SET is_published=true WHERE id=$1', [awayId]);
      const games = await reader.listGames({ limit: 100, offset: 0 });
      expect(games).toMatchObject([
        { homeTeam: { id: homeTeamId }, awayTeam: { id: awayTeamId } },
      ]);
      expect(games[0].resultFormat).toEqual({ mode: 'sum', unit: 'quarter', regularCount: 4 });
      expect(games[0].shootout).toBeNull();
      const fixtureId = fixtureResult.rows[0].id;
      await client.query(
        "INSERT INTO club_stat_metrics (club_id,code,label,scope,unit,enabled) VALUES ($1,'shots','Shots','team','count',true)",
        [homeId]);
      await client.query(
        "INSERT INTO game_stat_values (game_id,team_id,club_id,metric_code,value) VALUES ($1,$2,$3,'shots',0)",
        [fixtureId, homeTeamId, homeId]);
      expect((await client.query<{ value: number }>(
        'SELECT value::float8 AS value FROM game_stat_values WHERE game_id=$1', [fixtureId])).rows)
        .toEqual([{ value: 0 }]);
      await client.query('SAVEPOINT invalid_stats_club');
      await expect(client.query(
        "INSERT INTO game_stat_values (game_id,team_id,club_id,metric_code,value) VALUES ($1,$2,$3,'shots',2)",
        [fixtureId, awayTeamId, homeId])).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT invalid_stats_club');
      // A youth player who has game records in two clubs must only be summarized
      // in the requested club. A recorded zero still counts as one measured game.
      const playerId = (await client.query<{ id: string }>(
        "INSERT INTO players (first_name,last_name) VALUES ('Test','Player') RETURNING id",
      )).rows[0].id;
      await client.query(
        "INSERT INTO club_stat_metrics (club_id,code,label,scope,unit,enabled) VALUES " +
          "($1,'points','Points','player','count',true),($2,'points','Points','player','count',true)," +
          "($1,'accuracy','Accuracy','player','percent',true)",
        [homeId, awayId]);
      await client.query(
        "INSERT INTO game_stat_values (game_id,team_id,club_id,player_id,metric_code,value) VALUES " +
          "($1,$2,$3,$4,'points',0),($1,$5,$6,$4,'points',12),($1,$2,$3,$4,'accuracy',60)",
        [fixtureId, homeTeamId, homeId, playerId, awayTeamId, awayId]);
      await client.query("UPDATE club_stat_metrics SET enabled=false WHERE club_id=$1 AND code='accuracy'", [homeId]);
      const playerStatistics = createPlayerStatisticsRepository(client);
      const personal = await playerStatistics.getSummary(homeId, playerId, seasonId);
      expect(personal.seasons).toEqual([{ id: seasonId, label: '2026/27' }]);
      expect(personal.metrics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'points', games: 1, total: 0, average: 0 }),
        expect.objectContaining({ code: 'accuracy', enabled: false, games: 1, total: null, average: 60 }),
        expect.objectContaining({ code: 'assists', games: 0, total: null, average: null }),
      ]));
      expect(personal.metrics).not.toEqual(expect.arrayContaining([expect.objectContaining({ code: 'shots' })]));
      const otherSeason = await playerStatistics.getSummary(homeId, playerId, crypto.randomUUID());
      expect(otherSeason.metrics.find(({ code }) => code === 'points'))
        .toMatchObject({ games: 0, total: null, average: null });

      const player = (await client.query<{ id: string }>(
        "INSERT INTO players (first_name,last_name) VALUES ('Youth','Example') RETURNING id")).rows[0].id;
      await client.query('INSERT INTO player_home_club_periods (player_id,club_id,valid_from) VALUES ($1,$2,$3)',
        [player, homeId, '2026-01-01']);
      await client.query(
        'INSERT INTO player_team_memberships (player_id,team_id,season_id,is_primary) VALUES ($1,$2,$3,true)',
        [player, homeTeamId, seasonId]);
      await expect(reader.getRosterPlayerMeasurements(homeTeamId, homeId, seasonId, player)).resolves.toEqual({});
      await client.query(
        "INSERT INTO game_stat_values (game_id,team_id,club_id,player_id,metric_code,value) VALUES ($1,$2,$3,$4,'points',0)",
        [fixtureId, homeTeamId, homeId, player]);
      await expect(reader.getRosterPlayerMeasurements(homeTeamId, homeId, seasonId, player))
        .resolves.toEqual({ [fixtureId]: { points: 0 } });
      const alternateTeam = await createTeam(homeId, 'Alternate');
      await client.query('INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2)', [editionId, alternateTeam]);
      await client.query('INSERT INTO player_team_memberships (player_id,team_id,season_id,is_primary) VALUES ($1,$2,$3,false)',
        [player, alternateTeam, seasonId]);
      const altFixture = (await client.query<{ id: string }>('INSERT INTO games ' +
        '(competition_season_id,home_team_id,away_team_id,organizer_club_id,starts_at,status,home_score,away_score,is_published) ' +
        "VALUES ($1,$2,$3,$4,$5,'completed',66,52,false) RETURNING id",
        [editionId, alternateTeam, awayTeamId, homeId, '2026-10-19T15:00:00Z'])).rows[0].id;
      await client.query("INSERT INTO game_stat_values (game_id,team_id,club_id,player_id,metric_code,value) " +
        "VALUES ($1,$2,$3,$4,'points',12)", [altFixture, alternateTeam, homeId, player]);
      const stats = await playerStatistics.getTeamSummary(homeTeamId, homeId, seasonId, 'basketball');
      expect(stats.values).toEqual([{ playerId: player, code: 'points', games: 1, total: 0, average: 0 }]);
      expect(stats.metrics.find((metric) => metric.code === 'assists')).toBeDefined();
      expect((await playerStatistics.getTeamSummary(alternateTeam, homeId, seasonId, 'basketball')).values)
        .toEqual([{ playerId: player, code: 'points', games: 1, total: 12, average: 12 }]);
      expect((await playerStatistics.getTeamSummary(homeTeamId, homeId, crypto.randomUUID(), 'basketball')).values).toEqual([]);
      await client.query('DELETE FROM game_stat_values WHERE game_id=$1', [altFixture]);
      await client.query('DELETE FROM games WHERE id=$1', [altFixture]);
      await client.query('DELETE FROM player_team_memberships WHERE team_id=$1', [alternateTeam]);
      await client.query('DELETE FROM team_entries WHERE team_id=$1', [alternateTeam]);
      await client.query('DELETE FROM teams WHERE id=$1', [alternateTeam]);
      expect((await reader.getRosterPlayerMeasurements(homeTeamId, homeId, seasonId, player))?.[fixtureId]).not.toHaveProperty('goals');
      await expect(reader.getRosterPlayerMeasurements(awayTeamId, awayId, seasonId, player)).resolves.toBeNull();
      await expect(reader.getRosterPlayerMeasurements(homeTeamId, homeId, crypto.randomUUID(), player)).resolves.toBeNull();

      const format = { mode: 'sum', unit: 'half', regularCount: 2 };
      await client.query('UPDATE games SET result_format=$2 WHERE id=$1', [fixtureId, format]);
      expect((await reader.getGame(fixtureId))?.resultFormat).toEqual(format);
      const ruling = { kind: 'forfeit', winner: 'away', officialScore: { homeScore: 0, awayScore: 20 } };
      await client.query('UPDATE games SET result_ruling=$2 WHERE id=$1', [fixtureId, ruling]);
      expect(await reader.getGame(fixtureId)).toMatchObject({ ruling, homeScore: 66, awayScore: 52 });
      await client.query('SAVEPOINT ruling_without_played_score');
      await client.query(
        "UPDATE games SET status='cancelled', home_score=NULL, away_score=NULL WHERE id=$1", [fixtureId]);
      expect(await reader.getGame(fixtureId)).toMatchObject({ ruling, homeScore: null, awayScore: null });
      expect((await playerStatistics.getSummary(homeId, playerId, seasonId)).metrics.find(({ code }) => code === 'points'))
        .toMatchObject({ games: 0, total: null, average: null });
      await client.query('ROLLBACK TO SAVEPOINT ruling_without_played_score');
      await client.query('SAVEPOINT invalid_result');
      await expect(client.query('UPDATE games SET shootout_home_score=5 WHERE id=$1', [fixtureId]))
        .rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT invalid_result');
      expect(await reader.listEntries(editionId)).toHaveLength(2);
      expect((await reader.getTeamStats(homeTeamId)).overall).toMatchObject({
        played: 1, wins: 1, scored: 66, conceded: 52,
      });

      await client.query('SAVEPOINT statistics_phases');
      const friendlyCompetitionId = (await client.query<{ id: string }>(
        "INSERT INTO competitions (sport_type_id,name,kind) VALUES ($1,'Testspiele','friendly') RETURNING id",
        [sport])).rows[0].id;
      const friendlyEdition = await createEdition(friendlyCompetitionId, seasonId);
      const unrelatedTeam = await createTeam(homeId, 'Other division');
      const unregisteredSeason = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [sport, crypto.randomUUID(), '2028/29', '2028-07-01', '2029-07-01'])).rows[0].id;
      const unrelatedEditions = (await client.query<{ id: string }>(
        'INSERT INTO competition_seasons (competition_id,season_id) VALUES ($1,$2),($1,$3) RETURNING id',
        [friendlyCompetitionId, nextSeasonId, unregisteredSeason])).rows.map(({ id }) => id);
      await client.query('INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$3),($2,$3)',
        [...unrelatedEditions, unrelatedTeam]);
      const phase = (await client.query<{ id: string }>(
        "INSERT INTO competition_phases (competition_season_id,name,kind) VALUES ($1,'Finalserie','playoff') RETURNING id",
        [editionId])).rows[0].id;
      expect(await reader.listTeamStatisticsOptions(homeTeamId)).toEqual([
        { id: nextSeasonId, label: '2027/28', startsOn: '2027-07-01', endsOn: '2028-07-01', timezone: expect.any(String),
          editions: [{ id: futureEdition, name: 'League', kind: 'league', phases: [] }] },
        { id: seasonId, label: '2026/27', startsOn: '2026-07-01', endsOn: '2027-07-01', timezone: expect.any(String),
          editions: [
            { id: otherEdition, name: 'Cup', kind: 'cup', phases: [] },
            { id: editionId, name: 'League', kind: 'league', phases: [{ id: phase, name: 'Finalserie', kind: 'playoff' }] },
            { id: friendlyEdition, name: 'Testspiele', kind: 'friendly', phases: [] },
          ] },
      ]);
      const createPlayedGame = async (edition: string, phaseId: string | null, date: string, points: number) => {
        const gameId = (await client.query<{ id: string }>(
          'INSERT INTO games (competition_season_id,competition_phase_id,home_team_id,away_team_id,' +
          'organizer_club_id,starts_at,status,home_score,away_score,is_published) ' +
          "VALUES ($1,$2,$3,$4,$5,$6,'completed',60,40,true) RETURNING id",
          [edition, phaseId, homeTeamId, awayTeamId, homeId, date])).rows[0].id;
        await client.query(
          "INSERT INTO game_stat_values (game_id,team_id,club_id,player_id,metric_code,value) VALUES ($1,$2,$3,$4,'points',$5)",
          [gameId, homeTeamId, homeId, player, points]);
        return gameId;
      };
      const playoffGame = await createPlayedGame(editionId, phase, '2027-04-19T15:00:00Z', 30);
      await createPlayedGame(otherEdition, null, '2026-08-18T15:00:00Z', 18);
      const friendlyGame = await createPlayedGame(friendlyEdition, null, '2027-04-18T15:00:00Z', 90);
      expect(await reader.listCompetitionPhases(editionId)).toEqual([{ id: phase, kind: 'playoff', name: 'Finalserie' }]);
      expect(await reader.getGame(playoffGame)).toMatchObject({ phaseId: phase, phaseName: 'Finalserie' });
      expect((await reader.getTeamStats(homeTeamId, seasonId, homeId)).overall.played).toBe(3);
      expect((await reader.getTeamStats(homeTeamId, seasonId, homeId, { matchScope: 'friendly' })).recent)
        .toMatchObject([{ gameId: friendlyGame }]);
      expect((await reader.getTeamStats(homeTeamId, seasonId, homeId, { phaseKind: 'playoff' })).recent)
        .toMatchObject([{ gameId: playoffGame }]);
      expect((await reader.getTeamStats(homeTeamId, seasonId, homeId, { competitionSeasonId: editionId })).overall.played)
        .toBe(2);
      expect((await playerStatistics.getTeamSummary(homeTeamId, homeId, seasonId, 'basketball')).values)
        .toMatchObject([{ playerId: player, code: 'points', games: 3, total: 48, average: 16 }]);
      expect((await playerStatistics.getTeamSummary(homeTeamId, homeId, seasonId, 'basketball', { phaseId: phase })).values)
        .toMatchObject([{ playerId: player, code: 'points', games: 1, total: 30 }]);
      expect((await playerStatistics.getSummary(homeId, player, seasonId, { matchScope: 'friendly' })).metrics
        .find(({ code }) => code === 'points')).toMatchObject({ games: 1, total: 90 });
      expect(await reader.getRosterPlayerMeasurements(homeTeamId, homeId, seasonId, player, { phaseId: phase }))
        .toEqual({ [playoffGame]: { points: 30 } });
      await client.query('SAVEPOINT mismatched_competition_phase');
      await expect(client.query('UPDATE games SET competition_phase_id=$1 WHERE id=$2', [phase, friendlyGame]))
        .rejects.toMatchObject({ code: '23503', constraint: 'game_competition_phase' });
      await client.query('ROLLBACK TO SAVEPOINT mismatched_competition_phase');
      await expect(client.query('DELETE FROM competition_phases WHERE id=$1', [phase]))
        .rejects.toMatchObject({ code: '23503', constraint: 'game_competition_phase' });
      await client.query('ROLLBACK TO SAVEPOINT statistics_phases');

      await client.query('SAVEPOINT competition_phase_templates');
      const template = (await client.query<{ id: string }>(
        "INSERT INTO competition_phase_templates (competition_id,name,kind) VALUES ($1,'Hauptrunde','regular') RETURNING id",
        [compId])).rows[0].id;
      const existingPhase = (await client.query<{ id: string }>(
        "INSERT INTO competition_phases (competition_season_id,name,kind) VALUES ($1,'Hauptrunde','regular') RETURNING id",
        [editionId])).rows[0].id;
      await client.query('UPDATE games SET competition_phase_id=$1 WHERE id=$2', [existingPhase, fixtureId]);
      expect((await client.query('SELECT copy_competition_phase_templates($1) AS added', [editionId])).rows[0])
        .toEqual({ added: 0 });
      expect((await client.query('SELECT copy_competition_phase_templates($1) AS added', [futureEdition])).rows[0])
        .toEqual({ added: 1 });
      await client.query("UPDATE competition_phase_templates SET name='Grunddurchgang' WHERE id=$1", [template]);
      expect((await client.query('SELECT copy_competition_phase_templates($1) AS added', [editionId])).rows[0])
        .toEqual({ added: 0 });
      expect(await reader.getGame(fixtureId)).toMatchObject({ phaseId: existingPhase, phaseName: 'Hauptrunde' });
      expect(await reader.listCompetitionPhases(editionId)).toEqual([{ id: existingPhase, kind: 'regular', name: 'Hauptrunde' }]);
      const newSeasonId = (await client.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [sport, crypto.randomUUID(), '2028/29', '2028-07-01', '2029-07-01'])).rows[0].id;
      const newEdition = await createEdition(compId, newSeasonId);
      expect(await reader.listCompetitionPhases(newEdition)).toMatchObject([{ kind: 'regular', name: 'Grunddurchgang' }]);
      expect(await reader.listCompetitionPhases(otherEdition)).toEqual([]);
      await client.query('DELETE FROM competition_phase_templates WHERE id=$1', [template]);
      expect(await reader.getGame(fixtureId)).toMatchObject({ phaseId: existingPhase, phaseName: 'Hauptrunde' });
      await client.query('ROLLBACK TO SAVEPOINT competition_phase_templates');

      const app = Fastify();
      app.setErrorHandler((error, _request, reply) => {
        if (error instanceof AuthorizationError) return reply.status(error.status).send({ code: error.code });
        if (['23503', '23514'].includes((error as { code?: string }).code ?? '')) return reply.status(400).send({ code: 'INVALID_RELATION' });
        return reply.send(error);
      });
      registerOpponentRoutes(app, client, {
        authenticate: async (auth) => ({ id: auth === 'Away' ? awayId : homeId, systemAdmin: false }),
        listClubRoles: async () => [],
        memberships: {
          async getMembership(id, clubId) { return id === clubId ? { clubId, role: 'manager' } : null; },
        },
      });
      try {
        const homeCatalog = '/api/v1/admin/clubs/' + homeId + '/opponents';
        const awayCatalog = '/api/v1/admin/clubs/' + awayId + '/opponents';
        const create = await app.inject({ method: 'POST', url: homeCatalog, payload: { name: 'Visiting club' } });
        expect(create.statusCode).toBe(201);
        const opponent = create.json<{ id: string; name: string }>();
        expect(opponent).toEqual({ id: expect.any(String), name: 'Visiting club', active: true, logoUrl: null });
        expect((await client.query('SELECT id FROM clubs WHERE id=$1', [opponent.id])).rows).toEqual([]);
        const denyRead = await app.inject({ url: homeCatalog, headers: { authorization: 'Away' } });
        expect(denyRead.statusCode).toBe(403);
        const other = await app.inject({ url: awayCatalog, headers: { authorization: 'Away' } });
        expect(other.json()).toEqual({ items: [] });
        const denyNested = await app.inject({ method: 'POST', url: awayCatalog + '/' + opponent.id + '/teams',
          headers: { authorization: 'Away' }, payload: { name: 'Stolen team', ageGroupId: groupId } });
        expect(denyNested.statusCode).toBe(404);
        const teamUrl = homeCatalog + '/' + opponent.id + '/teams';
        const createTeam = await app.inject({ method: 'POST', url: teamUrl, payload: { name: 'U16', ageGroupId: groupId } });
        expect(createTeam.statusCode).toBe(201);
        expect(createTeam.json()).toMatchObject({ ageGroupId: groupId });
        const { id: localTeam } = createTeam.json<{ id: string }>();
        expect((await app.inject({ url: homeCatalog })).json().items[0].teams)
          .toEqual([expect.objectContaining({ id: localTeam, ageGroupId: groupId, ageGroupLabel: 'U16' })]);
        const deniedAgeUpdate = await app.inject({ method: 'PUT', url: teamUrl + '/' + localTeam,
          headers: { authorization: 'Away' }, payload: { name: 'U16', active: true, ageGroupId: null } });
        expect(deniedAgeUpdate.statusCode).toBe(403);
        await client.query('SAVEPOINT cannot_clear_official_class');
        const cleared = await app.inject({ method: 'PUT', url: teamUrl + '/' + localTeam,
          payload: { name: 'U16', active: true, ageGroupId: null } });
        expect(cleared.statusCode).toBe(400);
        await client.query('ROLLBACK TO SAVEPOINT cannot_clear_official_class');
        // Official registration cannot be cleared; legacy rename clients still preserve it.
        const assigned = await app.inject({ method: 'PUT', url: teamUrl + '/' + localTeam,
          payload: { name: 'U16', active: true, ageGroupId: groupId } });
        expect(assigned.statusCode).toBe(200);
        const foreignSport = (await client.query<{ id: string }>(
          'SELECT id FROM sport_types WHERE id<>$1 LIMIT 1', [sport])).rows[0].id;
        const foreignAge = (await client.query<{ id: string }>(
          'INSERT INTO age_groups(sport_type_id,code,label) VALUES ($1,$2,$3) RETURNING id',
          [foreignSport, crypto.randomUUID(), 'Foreign sport age'])).rows[0].id;
        await client.query('SAVEPOINT opponent_age_guard');
        await expect(client.query('UPDATE opponent_teams SET age_group_id=$2 WHERE id=$1',
          [localTeam, foreignAge])).rejects.toMatchObject({ code: '23514' });
        await client.query('ROLLBACK TO SAVEPOINT opponent_age_guard');
        // Legacy MCP clients omit ageGroupId: an ordinary rename must preserve it.
        const unchangedAge = await app.inject({ method: 'PUT', url: teamUrl + '/' + localTeam,
          payload: { name: 'U16', active: true } });
        expect(unchangedAge.json()).toMatchObject({ ageGroupId: groupId });
        await client.query('SAVEPOINT unregistered_opponent');
        await expect(client.query(
          'INSERT INTO games (competition_season_id,home_opponent_team_id,away_team_id,organizer_club_id,starts_at) ' +
          'VALUES ($1,$2,$3,$4,now())',
          [editionId, localTeam, homeTeamId, homeId])).rejects.toMatchObject({ code: '23503' });
        await client.query('ROLLBACK TO SAVEPOINT unregistered_opponent');
        await client.query('INSERT INTO competition_opponent_entries ' +
          '(competition_season_id,owner_club_id,opponent_team_id) VALUES ($1,$2,$3)',
          [editionId, homeId, localTeam]);
        expect(await reader.listOpponentEntries(editionId, homeId)).toEqual([
          { teamId: localTeam, clubName: 'Visiting club', teamName: 'U16', active: true },
        ]);
        expect(await reader.listOpponentEntries(editionId, awayId)).toEqual([]);
        expect(await reader.listOpponentEntries(crypto.randomUUID(), homeId)).toEqual([]);
        expect(JSON.stringify(await reader.listEntries(editionId))).not.toContain(localTeam);
        const fixture = await client.query<{ id: string }>(
          'INSERT INTO games (competition_season_id,home_opponent_team_id,away_team_id,' +
          'organizer_club_id,starts_at,status,home_score,away_score,is_published,notes) ' +
          "VALUES ($1,$2,$3,$4,$5,'completed',50,65,true,'Private notes') RETURNING id",
          [editionId, localTeam, homeTeamId, homeId, '2026-11-18T15:00:00Z']);
        const id = fixture.rows[0].id;
        const publicGame = await reader.getGame(id);
        expect(publicGame?.homeTeam).toEqual({ id: null, clubId: null, name: 'Visiting club U16', logoUrl: null });
        expect(publicGame).not.toHaveProperty('homeOpponentTeamId');
        expect(publicGame?.notes).toBeNull();
        expect((await reader.getGame(id, false))?.notes).toBe('Private notes');
        expect((await reader.listGames({ teamId: homeTeamId, homeAway: 'away', limit: 5, offset: 0 }))
          .map((game) => game.id)).toEqual([id]);
        expect(JSON.stringify(publicGame)).not.toContain(localTeam);
        expect((await reader.getGame(id, false))?.homeOpponentTeamId).toBe(localTeam);
        expect((await reader.getTeamStats(homeTeamId)).away.wins).toBe(1);
        const archive = await app.inject({ method: 'PUT', url: teamUrl + '/' + localTeam,
          payload: { name: 'Renamed', active: false } });
        expect(archive.statusCode).toBe(200);
        expect(archive.json()).toMatchObject({ ageGroupId: groupId });
        expect((await reader.getGame(id))?.homeTeam.name).toBe('Visiting club U16');
        await client.query('DELETE FROM competition_opponent_entries WHERE competition_season_id=$1 AND owner_club_id=$2',
          [editionId, homeId]);
        await client.query('UPDATE games SET home_opponent_team_id=$2, venue=$3 WHERE id=$1',
          [id, localTeam, 'Updated venue']);
        expect((await reader.getGame(id))?.homeTeam.name).toBe('Visiting club U16');
        await client.query('SAVEPOINT foreign_opponent');
        await expect(client.query(
          'INSERT INTO games (competition_season_id,home_team_id,away_opponent_team_id,organizer_club_id,starts_at) ' +
          'VALUES ($1,$2,$3,$4,now())', [editionId, awayTeamId, localTeam, awayId]))
          .rejects.toMatchObject({ code: '23503' });
        await client.query('ROLLBACK TO SAVEPOINT foreign_opponent');
        await client.query('UPDATE clubs SET is_published=false WHERE id=$1', [homeId]);
        expect(await reader.getGame(id)).toBeNull();
      } finally {
        await app.close();
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
