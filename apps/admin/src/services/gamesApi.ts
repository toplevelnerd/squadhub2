import type { StatMetric } from './gameStatsApi.js';
import { request, type Page } from './catalogApi.js';
import { statisticsParams, type CompetitionPhase, type CompetitionPhaseTarget, type StatisticsScope } from './statisticsScope.js';

export interface Season {
  id: string;
  code: string;
  label: string;
  sportCode: string;
  startsOn: string;
  endsOn: string;
  timezone: string;
}
export interface Competition {
  ownerClubId?: string | null;
  selected?: boolean;
  id: string;
  name: string;
  kind: 'league' | 'cup' | 'tournament' | 'friendly';
  sportCode: string;
  federationId: string | null;
  seasonId: string | null;
  competitionSeasonId: string | null;
  editionName: string | null;
  resultFormat?: ResultFormat | null;
}
export interface StatisticsEdition {
  id: string;
  name: string;
  kind: Competition['kind'];
  phases: CompetitionPhase[];
}
export interface TeamStatisticsSeason extends Pick<Season, 'id' | 'label' | 'startsOn' | 'endsOn' | 'timezone'> {
  editions: StatisticsEdition[];
}
export interface CompetitionOpponentEntry {
  teamId: string; clubName: string; teamName: string; active: boolean;
}
export interface CompetitionEntry {
  teamId: string;
  clubId: string;
  teamName: string;
  ageGroupLabel: string;
}
export interface Period {
  number: number;
  kind: 'regular' | 'overtime' | 'set';
  homeScore: number;
  awayScore: number;
}
export type GameStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
export type ResultFormat =
  | { mode: 'sum'; unit: 'half' | 'third' | 'quarter' | 'period'; regularCount: number }
  | { mode: 'sets_won'; setsToWin: number };
export interface ShootoutScore { homeScore: number; awayScore: number }
export interface ResultRuling {
  kind: 'forfeit' | 'awarded' | 'void' | 'other';
  winner?: 'home' | 'away' | 'draw';
  officialScore?: { homeScore: number; awayScore: number };
}
export interface GameDraft {
  competitionSeasonId: string;
  phaseId?: string | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeOpponentTeamId?: string;
  awayOpponentTeamId?: string;
  startsAt: string;
  venue: string | null;
  status: GameStatus;
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
  notes: string | null;
  published: boolean;
  periods: Period[];
  resultFormat?: ResultFormat | null;
  shootout?: ShootoutScore | null;
  ruling?: ResultRuling | null;
}
export interface Game {
  id: string;
  seasonId: string;
  seasonLabel: string;
  competitionSeasonId: string;
  phaseId?: string | null;
  phaseName?: string | null;
  competitionId: string;
  competitionName: string;
  sportCode: string;
  organizerClubId: string;
  homeTeam: { id: string | null; clubId: string | null; name: string; logoUrl: string | null };
  awayTeam: { id: string | null; clubId: string | null; name: string; logoUrl: string | null };
  homeOpponentTeamId?: string;
  awayOpponentTeamId?: string;
  startsAt: string;
  venue: string | null;
  status: GameStatus;
  homeScore: number | null;
  awayScore: number | null;
  wentOvertime: boolean;
  notes: string | null;
  published: boolean;
  periods?: Period[];
  resultFormat?: ResultFormat | null;
  shootout?: ShootoutScore | null;
  ruling?: ResultRuling | null;
}
export type TeamMatchOutcome = 'win' | 'loss' | 'draw';
export interface TeamScoringAverage {
  played: number;
  forPerGame: number | null;
  againstPerGame: number | null;
}
export interface TeamResultsSummary {
  scoring: Record<'overall' | TeamMatchOutcome, TeamScoringAverage>;
  streaks: {
    current: { outcome: TeamMatchOutcome; length: number } | null;
    longest: Record<TeamMatchOutcome, number>;
  };
  recent: { gameId: string; startsAt: string; outcome: TeamMatchOutcome }[];
  series?: { gameId: string; startsAt: string; scored: number; conceded: number }[];
  playerMetric?: 'points' | 'goals';
  playerMetrics?: StatMetric[];
  playerSeries?: { gameId: string; startsAt: string; opponent?: string; measurements: Record<string, number>; value: number | null }[];
}
function enc(value: string) { return encodeURIComponent(value); }
function competitionPhasePath(ownerId: string, target: CompetitionPhaseTarget) {
  const collection = target === 'competition' ? '/competitions/' : '/competition-seasons/';
  return collection + enc(ownerId) + '/phases';
}

export const gamesApi = {
  listSeasons: (sportCode: string) =>
    request<{ items: Season[] }>('/api/v1/seasons?sportCode=' + enc(sportCode)),
  createSeason: (sportTypeId: string, code: string, label: string,
    startsOn: string, endsOn: string, timezone: string) =>
    request<{ id: string }>('/api/v1/admin/seasons', 'POST',
      { sportTypeId, code, label, startsOn, endsOn, timezone }),
  listPhases: (seasonId: string) =>
    request<{ items: { id: string; code: string; startsOn: string; endsOn: string }[] }>(
      '/api/v1/seasons/' + enc(seasonId) + '/phases'),
  addPhase: (seasonId: string, code: 'pre' | 'regular' | 'post',
    startsOn: string, endsOn: string) =>
    request<{ id: string }>('/api/v1/admin/seasons/' + enc(seasonId) + '/phases',
      'POST', { code, startsOn, endsOn }),
  listCompetitions: (seasonId?: string, clubId?: string, federationId?: string) => {
    const q = new URLSearchParams();
    if (seasonId) q.set('seasonId', seasonId);
    if (clubId) q.set('clubId', clubId);
    if (federationId) q.set('federationId', federationId);
    return request<{ items: Competition[] }>('/api/v1/competitions' + (q.size ? '?' + q : ''));
  },
  selectCompetition: (id: string, clubId: string, selected: boolean) =>
    request('/api/v1/admin/competitions/' + enc(id) + '/selection', 'PUT', { clubId, selected }),
  createCompetition: (sportTypeId: string, name: string, kind: Competition['kind'], federationId: string | null = null, clubId?: string) =>
    request<{ id: string }>('/api/v1/admin/competitions', 'POST', { sportTypeId, name, kind, federationId, clubId }),
  addEdition: (competitionId: string, seasonId: string, name: string | null) =>
    request<{ id: string }>('/api/v1/admin/competitions/' + enc(competitionId) + '/seasons',
      'POST', { seasonId, name }),
  listCompetitionPhases: (ownerId: string, target: CompetitionPhaseTarget = 'edition', clubId?: string) =>
    request<{ items: CompetitionPhase[] }>('/api/v1' + competitionPhasePath(ownerId, target) + (clubId ? '?clubId=' + enc(clubId) : '')),
  saveCompetitionPhase: (ownerId: string, phaseId: string | null, phase: Omit<CompetitionPhase, 'id'>,
    target: CompetitionPhaseTarget) =>
    request<CompetitionPhase>('/api/v1/admin' + competitionPhasePath(ownerId, target) +
      (phaseId ? '/' + enc(phaseId) : ''), phaseId ? 'PUT' : 'POST', phase),
  deleteCompetitionPhase: (ownerId: string, phaseId: string, target: CompetitionPhaseTarget) =>
    request<void>('/api/v1/admin' + competitionPhasePath(ownerId, target) + '/' + enc(phaseId), 'DELETE'),
  copyCompetitionPhaseTemplates: (editionId: string) =>
    request<{ added: number }>('/api/v1/admin' + competitionPhasePath(editionId, 'edition') + '/from-template', 'POST'),
  listEntries: (editionId: string, clubId: string) =>
    request<{ items: CompetitionEntry[]; opponentEntries: CompetitionOpponentEntry[] }>(
      '/api/v1/admin/competition-seasons/' + enc(editionId) + '/entries?clubId=' +
      enc(clubId)),
  setParticipant: (editionId: string, clubId: string, teamId: string, kind: 'own' | 'opponent', selected: boolean) =>
    request<{ teamId: string; kind: 'own' | 'opponent'; selected: boolean }>(
      '/api/v1/admin/competition-seasons/' + enc(editionId) + '/entries',
      'PUT', { clubId, teamId, kind, selected }),
  registerTeam: (editionId: string, teamId: string) =>
    request<{ teamId: string }>('/api/v1/admin/competition-seasons/' + enc(editionId) + '/entries',
      'POST', { teamId }),
  listClubGames: (clubId: string, seasonId?: string, options?: {
    competitionId?: string; teamId?: string | undefined; offset?: number;
  }) => {
    const query = new URLSearchParams({ clubId, limit: '100' });
    if (seasonId) query.set('seasonId', seasonId);
    if (options?.competitionId) query.set('competitionId', options.competitionId);
    if (options?.teamId) query.set('teamId', options.teamId);
    if (options?.offset) query.set('offset', String(options.offset));
    return request<Page<Game>>('/api/v1/admin/games?' + query);
  },
  teamStatisticsOptions: (teamId: string) =>
    request<{ items: TeamStatisticsSeason[] }>('/api/v1/admin/teams/' + enc(teamId) + '/statistics-options'),
  teamResults: (teamId: string, seasonId: string, playerId?: string, scope: StatisticsScope = {}) => {
    const query = statisticsParams(scope, seasonId);
    if (playerId) query.set('playerId', playerId);
    return request<TeamResultsSummary>('/api/v1/admin/teams/' + enc(teamId) + '/results/summary?' + query);
  },
  getGame: (gameId: string) =>
    request<Game>('/api/v1/admin/games/' + enc(gameId)),
  createGame: (draft: GameDraft) =>
    request<Game>('/api/v1/admin/games', 'POST', draft),
  updateGame: (id: string, draft: GameDraft) =>
    request<Game>('/api/v1/admin/games/' + enc(id), 'PUT', draft),
  deleteGame: (id: string) =>
    request<void>('/api/v1/admin/games/' + enc(id), 'DELETE'),
};
