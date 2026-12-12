import { request } from './catalogApi.js';

export type CutoffBasis = 'season_start' | 'season_end';
export interface Federation {
  id: string;
  name: string;
  code: string;
  month: number | null;
  day: number | null;
  yearBasis: CutoffBasis | null;
}
export interface FederationRule {
  id: string;
  name: string;
  firstEligibleBirthDate: string | null;
}
export interface FederationDraft {
  name: string;
  code: string;
  month: number;
  day: number;
  yearBasis: CutoffBasis;
}
const enc = encodeURIComponent;
export const federationsApi = {
  list: (sportTypeId: string, clubId?: string) =>
    request<{ items: Federation[] }>('/api/v1/admin/federations?sportTypeId=' + enc(sportTypeId) + (clubId ? '&clubId=' + enc(clubId) : '')),
  create: (sportTypeId: string, draft: FederationDraft) =>
    request<Federation>('/api/v1/admin/federations?sportTypeId=' + enc(sportTypeId), 'POST', draft),
  update: (id: string, draft: FederationDraft) =>
    request<Federation>('/api/v1/admin/federations/' + enc(id), 'PUT', draft),
  rosterRules: (teamId: string, seasonId: string) =>
    request<{ items: FederationRule[] }>('/api/v1/admin/teams/' + enc(teamId) +
      '/roster-age-rules?seasonId=' + enc(seasonId)),
};
