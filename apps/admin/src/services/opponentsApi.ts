import { request } from './catalogApi.js';

export interface OpponentTeam { id: string; name: string; active: boolean }
export interface OpponentClub extends OpponentTeam { teams: OpponentTeam[] }
const base = (id: string) => '/api/v1/admin/clubs/' + encodeURIComponent(id) + '/opponents';
const suffix = (id: string) => '/' + encodeURIComponent(id);

export const opponentsApi = {
  list: (clubId: string) => request<{ items: OpponentClub[] }>(base(clubId)),
  createClub: (clubId: string, name: string) =>
    request<OpponentTeam>(base(clubId), 'POST', { name }),
  updateClub: (clubId: string, id: string, name: string, active: boolean) =>
    request<OpponentTeam>(base(clubId) + suffix(id), 'PUT', { name, active }),
  createTeam: (clubId: string, id: string, name: string) =>
    request<OpponentTeam>(base(clubId) + suffix(id) + '/teams', 'POST', { name }),
  updateTeam: (clubId: string, id: string, teamId: string, name: string, active: boolean) =>
    request<OpponentTeam>(base(clubId) + suffix(id) + '/teams' + suffix(teamId), 'PUT', { name, active }),
};
