import type { StatMetric } from './gameStatsApi.js';
import { request, type Page } from './catalogApi.js';
import { statisticsParams, type StatisticsScope } from './statisticsScope.js';

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  biography: string | null;
  homeClubId: string;
  loanHomeClubId: string | null;
  birthDate: string | null;
  nationality: string | null;
  email: string | null;
  phone: string | null;
  published: boolean;
}
export interface PlayerListEntry extends Player { ageClass: string | null }
export type PlayerDraft = Omit<Player, 'id' | 'homeClubId'>;
export interface RosterEntry {
  playerId: string;
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  jerseyNumber: number | null;
  position: string | null;
  primary: boolean;
}
export interface PlayerTeamHistoryRow {
  playerId: string;
  firstName: string;
  lastName: string;
  teamId: string;
  teamName: string;
  seasonId: string;
  seasonLabel: string;
}
export interface PlayerTeamAssignment {
  teamId: string;
  teamName: string;
  seasonId: string;
  seasonLabel: string;
  primary: boolean;
  past: boolean;
}
export interface PlayerStatistics {
  seasons: { id: string; label: string }[];
  metrics: (StatMetric & { games: number; total: number | null; average: number | null })[];
}
export interface Membership {
  playerId: string;
  seasonId: string;
  teamId: string;
  jerseyNumber: number | null;
  position: string | null;
}
export interface RosterRequest {
  id: string;
  playerId: string;
  seasonId: string;
  teamId: string;
  requestingClubId: string;
  state: string;
  firstName: string;
  lastName: string;
  createdAt: string;
}
export interface TransferRequest {
  id: string;
  playerId: string;
  previousClubId: string;
  nextClubId: string;
  effectiveFrom: string;
  state: string;
  previousApprovedBy: string | null;
  nextApprovedBy: string | null;
}
const enc = encodeURIComponent;

const list = (clubId: string, offset = 0) =>
  request<Page<PlayerListEntry>>('/api/v1/admin/clubs/' + enc(clubId) + '/players?limit=100&offset=' + offset);

export const playersApi = {
  list,
  async listAll(clubId: string) {
    const items: Player[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const result: Page<Player> = await list(clubId, offset);
      items.push(...result.items);
      offset = result.page.nextOffset;
    }
    return items;
  },
  teamHistory: (clubId: string, filters: { seasonId: string; query: string; offset: number }) => {
    const params = new URLSearchParams({ limit: '50', offset: String(filters.offset) });
    if (filters.seasonId) params.set('seasonId', filters.seasonId);
    if (filters.query) params.set('q', filters.query);
    return request<Page<PlayerTeamHistoryRow>>(
      '/api/v1/admin/clubs/' + enc(clubId) + '/player-team-history?' + params,
    );
  },
  playerTeamAssignments: (id: string, clubId: string) =>
    request<{ items: PlayerTeamAssignment[] }>('/api/v1/admin/players/' + enc(id) + '/team-history?clubId=' + enc(clubId)),
  statistics: (id: string, clubId: string, seasonId?: string, scope: StatisticsScope = {}) => {
    const params = statisticsParams(scope, seasonId);
    params.set('clubId', clubId);
    return request<PlayerStatistics>('/api/v1/admin/players/' + enc(id) + '/statistics?' + params);
  },
  get: (id: string) =>
    request<Player>('/api/v1/admin/players/' + enc(id)),
  create: (clubId: string, draft: PlayerDraft) =>
    request<Player>('/api/v1/admin/clubs/' + enc(clubId) + '/players', 'POST', draft),
  update: (id: string, draft: PlayerDraft) =>
    request<Player>('/api/v1/admin/players/' + enc(id), 'PUT', draft),
  roster: (teamId: string, seasonId: string) =>
    request<{ items: RosterEntry[] }>('/api/v1/admin/teams/' + enc(teamId) +
      '/roster?seasonId=' + enc(seasonId)),
  memberships: (playerId: string) =>
    request<{ items: Array<Membership & { clubId: string; primary: boolean }> }>(
      '/api/v1/admin/players/' + enc(playerId) + '/memberships'),
  assignOwn: (draft: Membership) =>
    request('/api/v1/admin/roster/memberships', 'POST', draft),
  requestCross: (draft: Membership) =>
    request<{ requestId: string }>('/api/v1/admin/roster/requests', 'POST', draft),
  rosterRequests: (clubId: string) =>
    request<{ items: RosterRequest[] }>('/api/v1/admin/roster/requests?clubId=' + enc(clubId)),
  reviewRosterRequest: (id: string, approved: boolean) =>
    request('/api/v1/admin/roster/requests/' + enc(id) + '/review', 'POST', { approved }),
  setPrimary: (playerId: string, seasonId: string, teamId: string) =>
    request('/api/v1/admin/players/' + enc(playerId) + '/primary-team',
      'PUT', { seasonId, teamId }),
  removeMembership: (playerId: string, seasonId: string,
    teamId: string, replacementTeamId?: string) =>
    request<void>('/api/v1/admin/players/' + enc(playerId) +
      '/seasons/' + enc(seasonId) + '/teams/' + enc(teamId) +
      (replacementTeamId ? '?replacementTeamId=' + enc(replacementTeamId) : ''), 'DELETE'),
  transferRequests: (clubId: string) =>
    request<{ items: TransferRequest[] }>(
      '/api/v1/admin/player-transfers?clubId=' + enc(clubId)),
  requestTransfer: (playerId: string, nextClubId: string, effectiveFrom: string) =>
    request<{ requestId: string }>('/api/v1/admin/player-transfers', 'POST',
      { playerId, nextClubId, effectiveFrom }),
  reviewTransfer: (id: string, actingClubId: string, approved: boolean, overrideReason?: string) =>
    request('/api/v1/admin/player-transfers/' + enc(id) + '/review',
      'POST', { actingClubId, approved, ...(overrideReason ? { overrideReason } : {}) }),
};
