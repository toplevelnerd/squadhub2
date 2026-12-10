import { request } from './catalogApi.js';
import { statisticsParams, type StatisticsScope } from './statisticsScope.js';

export interface StatMetric {
  code: string;
  label: string;
  scope: 'player' | 'team';
  unit: 'count' | 'minutes' | 'percent' | 'number';
  enabled: boolean;
}
export interface StatValue { code: string; playerId: string | null; value: number | null }
export interface StatsBoard {
  metrics: StatMetric[];
  values: StatValue[];
  players: { id: string; firstName: string; lastName: string }[];
}
export interface TeamPlayerStats {
  metrics: StatMetric[];
  values: { playerId: string; code: string; games: number; total: number | null; average: number }[];
}
const e = encodeURIComponent;
const metricPath = (clubId: string) => '/api/v1/admin/clubs/' + e(clubId) + '/stat-metrics';
const gamePath = (gameId: string, teamId: string) => '/api/v1/admin/games/' + e(gameId) + '/statistics?teamId=' + e(teamId);
export const gameStatsApi = {
  teamPlayers: (teamId: string, seasonId: string, scope: StatisticsScope = {}) => request<TeamPlayerStats>(
    '/api/v1/admin/teams/' + e(teamId) + '/player-statistics?' + statisticsParams(scope, seasonId)),

  metrics: (clubId: string) => request<{ items: StatMetric[] }>(metricPath(clubId)),
  configure: (clubId: string, metric: StatMetric) =>
    request<{ items: StatMetric[] }>(metricPath(clubId), 'PUT', metric),
  get: (gameId: string, teamId: string) => request<StatsBoard>(gamePath(gameId, teamId)),
  save: (gameId: string, teamId: string, values: StatValue[]) =>
    request<StatsBoard>(gamePath(gameId, teamId), 'PUT', { values }),
};
