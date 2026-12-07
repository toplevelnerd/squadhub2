import { request } from './catalogApi.js';

export interface Coach {
  id: string;
  clubId: string;
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  biography: string | null;
  email: string | null;
  phone: string | null;
  published: boolean;
}
export type CoachDraft = Omit<Coach, 'id' | 'clubId'>;
export interface CoachTeamRole {
  teamId: string;
  seasonId: string;
  teamName: string;
  role: string;
}
const enc = encodeURIComponent;
export const coachesApi = {
  list: (clubId: string) =>
    request<{ items: Coach[] }>('/api/v1/admin/clubs/' + enc(clubId) + '/coaches'),
  get: (id: string) => request<Coach>('/api/v1/admin/coaches/' + enc(id)),
  create: (clubId: string, draft: CoachDraft) =>
    request<Coach>('/api/v1/admin/clubs/' + enc(clubId) + '/coaches', 'POST', draft),
  update: (id: string, draft: CoachDraft) =>
    request<Coach>('/api/v1/admin/coaches/' + enc(id), 'PUT', draft),
  roles: (id: string) =>
    request<{ items: CoachTeamRole[] }>('/api/v1/admin/coaches/' + enc(id) + '/roles'),
  addRole: (id: string, teamId: string, seasonId: string, role: string) =>
    request('/api/v1/admin/coaches/' + enc(id) + '/roles', 'POST',
      { teamId, seasonId, role }),
  removeRole: (id: string, teamId: string, seasonId: string, role: string) =>
    request<void>('/api/v1/admin/coaches/' + enc(id) + '/roles?' +
      new URLSearchParams({ teamId, seasonId, role }).toString(), 'DELETE'),
};
