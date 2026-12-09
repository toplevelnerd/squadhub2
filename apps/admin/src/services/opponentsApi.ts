import { request } from './catalogApi.js';

export interface OpponentRecord { id: string; name: string; active: boolean }
export interface OpponentTeam extends OpponentRecord { ageGroupId: string | null; ageGroupLabel?: string | null; federationId?: string | null; federationName?: string | null }
export interface OpponentClub extends OpponentRecord { teams: OpponentTeam[] }
const base = (id: string) => '/api/v1/admin/clubs/' + encodeURIComponent(id) + '/opponents';
const suffix = (id: string) => '/' + encodeURIComponent(id);

export const opponentsApi = {
  list: (clubId: string) => request<{ items: OpponentClub[] }>(base(clubId)),
  createClub: (clubId: string, name: string) =>
    request<OpponentRecord>(base(clubId), 'POST', { name }),
  updateClub: (clubId: string, id: string, name: string, active: boolean) =>
    request<OpponentRecord>(base(clubId) + suffix(id), 'PUT', { name, active }),
  createTeam: (clubId: string, id: string, name: string, ageGroupId: string | null = null) =>
    request<OpponentTeam>(base(clubId) + suffix(id) + '/teams', 'POST', { name, ageGroupId }),
  updateTeam: (clubId: string, id: string, teamId: string, name: string, active: boolean, ageGroupId?: string | null) =>
    request<OpponentTeam>(base(clubId) + suffix(id) + '/teams' + suffix(teamId), 'PUT', { name, active,
      ...(ageGroupId === undefined ? {} : { ageGroupId }) }),
};
