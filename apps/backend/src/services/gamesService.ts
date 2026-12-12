import type { Pool, PoolClient } from 'pg';
import { AuthorizationError, requireAction, type Actor, type MembershipLookup } from '../authorization/policy.js';
import { GameScoreError, validateGameScore, type GameScore } from '../domain/scoreRules.js';
import { competitionPhaseTargets, createGamesRepository, type CompetitionPhaseTarget } from '../repositories/gamesRepository.js';
import type { CompetitionPhaseInput } from '../statisticsQuery.js';

export interface GameDraft extends GameScore {
  competitionSeasonId: string;
  phaseId?: string | null | undefined;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeOpponentTeamId?: string;
  awayOpponentTeamId?: string;
  startsAt: string;
  venue: string | null;
  notes: string | null;
  published: boolean;
}

type TeamContext = { club_id: string; sport_code: string };

export function createGameMutationService(pool: Pool, memberships: MembershipLookup) {
  const reader = createGamesRepository(pool);

  async function withTransaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const value = await work(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function audit(client: PoolClient, actor: Actor, clubId: string,
    action: string, resourceId: string, before: unknown, after: unknown) {
    await client.query(
      'INSERT INTO domain_audit_events ' +
      '(actor_user_id,club_id,resource_type,resource_id,action,before_value,after_value) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [actor.id, clubId, 'game', resourceId, action,
        before === null ? null : JSON.stringify(before),
        after === null ? null : JSON.stringify(after)],
    );
  }

  async function selectEnteredCompetition(client: PoolClient, clubId: string, editionId: string) {
    await client.query('INSERT INTO club_competition_selections(club_id,competition_id) ' +
      'SELECT $1,competition_id FROM competition_seasons WHERE id=$2 ON CONFLICT DO NOTHING', [clubId,editionId]);
  }
  async function getOwningTeam(client: PoolClient, teamId: string | null,
    competitionSeasonId: string): Promise<TeamContext> {
    const result = await client.query<TeamContext>(
      'SELECT t.club_id, sp.code AS sport_code FROM teams t ' +
      'JOIN clubs c ON c.id = t.club_id ' +
      'JOIN sport_types sp ON sp.id = c.sport_type_id ' +
      'JOIN team_entries te ON te.team_id = t.id ' +
      'WHERE t.id = $1 AND te.competition_season_id = $2',
      [teamId, competitionSeasonId],
    );
    if (!result.rows[0]) {
      throw new GameScoreError('The owning club team must be registered in the competition season');
    }
    return result.rows[0];
  }

  async function requireOpponent(client: PoolClient, clubId: string, input: GameDraft,
    previouslySelected?: string | null) {
    const opponent = input.homeOpponentTeamId ?? input.awayOpponentTeamId;
    if (!opponent) return;
    const result = await client.query(
      'SELECT 1 FROM opponent_teams t JOIN opponent_clubs c ON c.id=t.opponent_club_id ' +
      'AND c.owner_club_id=t.owner_club_id WHERE t.id=$1 AND t.owner_club_id=$2 ' +
      'AND (t.id=$3 OR (t.is_active AND c.is_active AND EXISTS (' +
      'SELECT 1 FROM competition_opponent_entries e WHERE e.opponent_team_id=t.id ' +
      'AND e.owner_club_id=t.owner_club_id AND e.competition_season_id=$4))) FOR KEY SHARE OF t,c',
      [opponent, clubId, previouslySelected ?? null, input.competitionSeasonId],
    );
    if (!result.rowCount) throw new GameScoreError('Opponent team must be active and registered in the competition season');
  }

  async function writePeriods(client: PoolClient, gameId: string, periods: GameScore['periods']) {
    await client.query('DELETE FROM game_period_scores WHERE game_id = $1', [gameId]);
    for (const period of periods) {
      await client.query(
        'INSERT INTO game_period_scores ' +
        '(game_id,period_number,period_kind,home_score,away_score) VALUES ($1,$2,$3,$4,$5)',
        [gameId, period.number, period.kind, period.homeScore, period.awayScore],
      );
    }
  }

  return {
    async createCompetitionPhase(actor: Actor, ownerId: string, input: CompetitionPhaseInput, target: CompetitionPhaseTarget) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const { table, ownerColumn } = competitionPhaseTargets[target];
      const result = await pool.query<CompetitionPhaseInput & { id: string }>(
        'INSERT INTO ' + table + ' (' + ownerColumn + ',name,kind) VALUES ($1,$2,$3) RETURNING id,name,kind',
        [ownerId, input.name, input.kind],
      );
      return result.rows[0];
    },

    async updateCompetitionPhase(actor: Actor, ownerId: string, id: string, input: CompetitionPhaseInput,
      target: CompetitionPhaseTarget) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const { table, ownerColumn } = competitionPhaseTargets[target];
      const result = await pool.query<CompetitionPhaseInput & { id: string }>(
        'UPDATE ' + table + ' SET name=$3,kind=$4 WHERE ' + ownerColumn + '=$1 AND id=$2 RETURNING id,name,kind',
        [ownerId, id, input.name, input.kind],
      );
      return result.rows[0] ?? null;
    },

    async deleteCompetitionPhase(actor: Actor, ownerId: string, id: string, target: CompetitionPhaseTarget) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const { table, ownerColumn } = competitionPhaseTargets[target];
      return Boolean((await pool.query(
        'DELETE FROM ' + table + ' WHERE ' + ownerColumn + '=$1 AND id=$2',
        [ownerId, id],
      )).rowCount);
    },

    async copyCompetitionPhaseTemplates(actor: Actor, editionId: string) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const result = await pool.query<{ added: number | null }>(
        'SELECT copy_competition_phase_templates($1) AS added', [editionId],
      );
      return result.rows[0].added;
    },

    async createGame(actor: Actor, input: GameDraft) {
      const id = await withTransaction(async (client) => {
        const home = await getOwningTeam(client, input.homeTeamId ?? input.awayTeamId, input.competitionSeasonId);
        await requireAction(actor, 'game.create',
          { type: 'game', id: null, clubId: home.club_id }, memberships);
        await requireOpponent(client, home.club_id, input);
        validateGameScore(home.sport_code, input);
        const result = await client.query<{ id: string }>(
          'INSERT INTO games ' +
          '(competition_season_id,home_team_id,away_team_id,organizer_club_id,' +
          'starts_at,venue,status,home_score,away_score,went_overtime,notes,is_published,' +
          'home_opponent_team_id,away_opponent_team_id,result_format,shootout_home_score,shootout_away_score,result_ruling,competition_phase_id) ' +
          'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id',
          [input.competitionSeasonId, input.homeTeamId, input.awayTeamId, home.club_id,
            input.startsAt, input.venue, input.status, input.homeScore, input.awayScore,
            input.wentOvertime, input.notes, input.published,
            input.homeOpponentTeamId ?? null, input.awayOpponentTeamId ?? null,
            input.resultFormat ?? null, input.shootout?.homeScore ?? null, input.shootout?.awayScore ?? null,
            input.ruling ?? null, input.phaseId ?? null],
        );
        const gameId = result.rows[0].id;
        await writePeriods(client, gameId, input.periods);
        await audit(client, actor, home.club_id, 'game.create', gameId, null, input);
        return gameId;
      });
      return reader.getGame(id, false);
    },

    async updateGame(actor: Actor, id: string, input: GameDraft) {
      const didUpdate = await withTransaction(async (client) => {
        const existing = await client.query<{
          organizer_club_id: string; competition_season_id: string;
          competition_phase_id: string | null;
          home_team_id: string | null; away_team_id: string | null;
          home_opponent_team_id: string | null; away_opponent_team_id: string | null;
          result_format: GameScore['resultFormat'];
          result_ruling: GameScore['ruling'];
          shootout_home_score: number | null; shootout_away_score: number | null;
        }>('SELECT organizer_club_id, competition_season_id, competition_phase_id, home_team_id, away_team_id, ' +
          'home_opponent_team_id, away_opponent_team_id, result_format, result_ruling, shootout_home_score, shootout_away_score ' +
          'FROM games WHERE id = $1 FOR UPDATE', [id]);
        if (!existing.rows[0]) return false;
        const before = existing.rows[0];
        await requireAction(actor, 'game.update',
          { type: 'game', id, clubId: before.organizer_club_id }, memberships);
        const home = await getOwningTeam(client, input.homeTeamId ?? input.awayTeamId, input.competitionSeasonId);
        if (home.club_id !== before.organizer_club_id) {
          await requireAction(actor, 'game.create',
            { type: 'game', id: null, clubId: home.club_id }, memberships);
        }
        await requireOpponent(client, home.club_id, input,
          before.competition_season_id === input.competitionSeasonId && before.organizer_club_id === home.club_id
            ? before.home_opponent_team_id ?? before.away_opponent_team_id : null);
        const resultFormat = input.resultFormat === undefined ? before.result_format ?? null : input.resultFormat;
        const previousShootout = before.shootout_home_score != null && before.shootout_away_score != null
          ? { homeScore: before.shootout_home_score, awayScore: before.shootout_away_score } : null;
        const shootout = input.shootout === undefined ? previousShootout : input.shootout;
        const ruling = input.ruling === undefined ? before.result_ruling ?? null : input.ruling;
        const phaseId = input.phaseId === undefined
          ? (input.competitionSeasonId === before.competition_season_id ? before.competition_phase_id : null)
          : input.phaseId;
        validateGameScore(home.sport_code, { ...input, resultFormat, shootout, ruling });
        await client.query(
          'UPDATE games SET competition_season_id=$2, home_team_id=$3, away_team_id=$4,' +
          'organizer_club_id=$5, starts_at=$6, venue=$7, status=$8, home_score=$9,' +
          'away_score=$10, went_overtime=$11, notes=$12, is_published=$13,' +
          'home_opponent_team_id=$14, away_opponent_team_id=$15, result_format=$16,' +
          'shootout_home_score=$17, shootout_away_score=$18, result_ruling=$19, competition_phase_id=$20, updated_at=now() WHERE id=$1',
          [id, input.competitionSeasonId, input.homeTeamId, input.awayTeamId,
            home.club_id, input.startsAt, input.venue, input.status, input.homeScore,
            input.awayScore, input.wentOvertime, input.notes, input.published,
            input.homeOpponentTeamId ?? null, input.awayOpponentTeamId ?? null,
            resultFormat, shootout?.homeScore ?? null, shootout?.awayScore ?? null, ruling, phaseId],
        );
        await writePeriods(client, id, input.periods);
        await audit(client, actor, before.organizer_club_id, 'game.update', id, before, { ...input, resultFormat, shootout, ruling, phaseId });
        return true;
      });
      return didUpdate ? reader.getGame(id, false) : null;
    },

    async deleteGame(actor: Actor, id: string) {
      return withTransaction(async (client) => {
        const result = await client.query<{ organizer_club_id: string }>(
          'SELECT organizer_club_id FROM games WHERE id=$1 FOR UPDATE', [id],
        );
        const before = result.rows[0];
        if (!before) return false;
        await requireAction(actor, 'game.delete',
          { type: 'game', id, clubId: before.organizer_club_id }, memberships);
        await client.query('DELETE FROM games WHERE id=$1', [id]);
        await audit(client, actor, before.organizer_club_id, 'game.delete', id, before, null);
        return true;
      });
    },

    async registerTeam(actor: Actor, competitionSeasonId: string, teamId: string) {
      return withTransaction(async (client) => {
        const result = await client.query<{ club_id: string }>(
          'SELECT club_id FROM teams WHERE id=$1', [teamId],
        );
        if (!result.rows[0]) return false;
        await requireAction(actor, 'game.create',
          { type: 'game', id: null, clubId: result.rows[0].club_id }, memberships);
        const available = await client.query('SELECT 1 FROM competition_seasons s JOIN competitions c ON c.id=s.competition_id ' +
          'WHERE s.id=$1 AND (c.owner_club_id IS NULL OR c.owner_club_id=$2)', [competitionSeasonId, result.rows[0].club_id]);
        if (!available.rowCount) return false;
        await client.query(
          'INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2)' +
          ' ON CONFLICT DO NOTHING', [competitionSeasonId, teamId],
        );
        await selectEnteredCompetition(client, result.rows[0].club_id, competitionSeasonId);
        return true;
      });
    },

    async setCompetitionParticipant(actor: Actor, editionId: string, clubId: string,
      teamId: string, kind: 'own' | 'opponent', selected: boolean) {
      await requireAction(actor, 'game.create', { type: 'game', id: null, clubId }, memberships);
      return withTransaction(async (client) => {
        const edition = await client.query(
          'SELECT 1 FROM competition_seasons s JOIN competitions c ON c.id=s.competition_id ' +
          'JOIN clubs owner ON owner.id=$2 AND owner.sport_type_id=c.sport_type_id WHERE s.id=$1 AND (c.owner_club_id IS NULL OR c.owner_club_id=$2)',
          [editionId, clubId]);
        if (!edition.rowCount) return false;
        if (kind === 'opponent') {
          const opponent = await client.query(
            'SELECT 1 FROM opponent_teams t JOIN opponent_clubs c ON c.id=t.opponent_club_id ' +
            'AND c.owner_club_id=t.owner_club_id WHERE t.id=$1 AND t.owner_club_id=$2 ' +
            'AND (NOT $3::boolean OR (t.is_active AND c.is_active)) FOR SHARE OF t,c',
            [teamId, clubId, selected]);
          if (!opponent.rowCount) return false;
          if (selected) {
            await client.query(
              'INSERT INTO competition_opponent_entries (competition_season_id,owner_club_id,opponent_team_id) ' +
              'VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [editionId, clubId, teamId]);
          } else {
            await client.query('DELETE FROM competition_opponent_entries ' +
              'WHERE competition_season_id=$1 AND owner_club_id=$2 AND opponent_team_id=$3',
            [editionId, clubId, teamId]);
          }
        } else {
          const own = await client.query(
            'SELECT 1 FROM teams WHERE id=$1 AND club_id=$2 AND (NOT $3::boolean OR is_active) FOR SHARE',
            [teamId, clubId, selected]);
          if (!own.rowCount) return false;
          if (selected) {
            await client.query('INSERT INTO team_entries (competition_season_id,team_id) VALUES ($1,$2) ' +
              'ON CONFLICT DO NOTHING', [editionId, teamId]);
          } else {
            await client.query('DELETE FROM team_entries WHERE competition_season_id=$1 AND team_id=$2',
              [editionId, teamId]);
          }
        }
        if (selected) await selectEnteredCompetition(client, clubId, editionId);
        return true;
      });
    },

    async createSeason(actor: Actor, input: {
      sportTypeId: string; code: string; label: string;
      startsOn: string; endsOn: string; timezone: string;
    }) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const result = await pool.query<{ id: string }>(
        'INSERT INTO seasons (sport_type_id,code,label,starts_on,ends_on,timezone) ' +
        'VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [input.sportTypeId, input.code, input.label,
          input.startsOn, input.endsOn, input.timezone],
      );
      return result.rows[0].id;
    },

    async addSeasonPhase(actor: Actor, seasonId: string,
      input: { code: string; startsOn: string; endsOn: string }) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      const result = await pool.query<{ id: string }>(
        'INSERT INTO season_phases (season_id,code,starts_on,ends_on) ' +
        'VALUES ($1,$2,$3,$4) RETURNING id',
        [seasonId, input.code, input.startsOn, input.endsOn],
      );
      return result.rows[0].id;
    },

    async selectCompetition(actor: Actor, clubId: string, id: string, selected: boolean) {
      await requireAction(actor, 'club.update', { type: 'club', id: clubId }, memberships);
      return withTransaction(async (client) => {
        const available = await client.query('SELECT 1 FROM competitions c JOIN clubs b ON b.sport_type_id=c.sport_type_id ' +
          'WHERE b.id=$1 AND c.id=$2 AND (c.owner_club_id IS NULL OR c.owner_club_id=b.id)', [clubId, id]);
        if (!available.rowCount) return false;
        if (selected) await client.query('INSERT INTO club_competition_selections VALUES ($1,$2) ON CONFLICT DO NOTHING', [clubId, id]);
        else await client.query('DELETE FROM club_competition_selections WHERE club_id=$1 AND competition_id=$2', [clubId, id]);
        return true;
      });
    },
    async createCompetition(actor: Actor, input: {
      sportTypeId: string; federationId: string | null; name: string; kind: string; clubId?: string | undefined;
    }) {
      const owner = input.clubId;
      if (owner) await requireAction(actor, 'club.update', { type: 'club', id: owner }, memberships);
      else if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      return withTransaction(async (client) => {
        const result = await client.query<{ id: string }>(
          'INSERT INTO competitions (sport_type_id,federation_id,name,kind,owner_club_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [input.sportTypeId, input.federationId, input.name, input.kind, owner ?? null]);
        const id = result.rows[0].id;
        if (owner) await client.query('INSERT INTO club_competition_selections VALUES ($1,$2)', [owner,id]);
        return id;
      });
    },

    async updateCompetition(actor: Actor, id: string, input: {
      federationId: string | null; name: string; kind: string;
    }) {
      if (!actor.systemAdmin) throw new AuthorizationError(403, 'ACCESS_DENIED');
      return withTransaction(async (client) => {
        const previous = await client.query<{
          id: string; sportTypeId: string; federationId: string | null; name: string; kind: string;
        }>('SELECT id, sport_type_id AS "sportTypeId", federation_id AS "federationId", name, kind ' +
          'FROM competitions WHERE id=$1 FOR UPDATE', [id]);
        const before = previous.rows[0];
        if (!before) return null;
        // Keep the sport immutable and let PostgreSQL enforce federation/entry integrity.
        const result = await client.query<{
          id: string; sportTypeId: string; federationId: string | null; name: string; kind: string;
        }>('UPDATE competitions SET federation_id=$2,name=$3,kind=$4 WHERE id=$1 ' +
          'RETURNING id, sport_type_id AS "sportTypeId", federation_id AS "federationId", name, kind',
        [id, input.federationId, input.name, input.kind]);
        const after = result.rows[0];
        await client.query(
          'INSERT INTO domain_audit_events ' +
          '(actor_user_id,resource_type,resource_id,action,before_value,after_value) ' +
          'VALUES ($1,$2,$3,$4,$5,$6)',
          [actor.id, 'competition', id, 'competition.update', JSON.stringify(before), JSON.stringify(after)],
        );
        return after;
      });
    },

    async addCompetitionSeason(actor: Actor, competitionId: string,
      input: { seasonId: string; name: string | null }) {
      if (!actor.systemAdmin) {
        const row = (await pool.query<{ owner_club_id: string | null }>('SELECT owner_club_id FROM competitions WHERE id=$1', [competitionId])).rows[0];
        if (!row?.owner_club_id) throw new AuthorizationError(403, 'ACCESS_DENIED');
        await requireAction(actor, 'club.update', { type: 'club', id: row.owner_club_id }, memberships);
      }
      const result = await pool.query<{ id: string }>(
        'INSERT INTO competition_seasons (competition_id,season_id,name) ' +
        'VALUES ($1,$2,$3) RETURNING id',
        [competitionId, input.seasonId, input.name],
      );
      return result.rows[0].id;
    },
  };
}
