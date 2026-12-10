import { getAccessToken } from './auth.js';
import type { Season } from './gamesApi.js';

export interface Page<T> {
  items: T[];
  page: { limit: number; offset: number; nextOffset: number | null };
}

export interface Club {
  id: string;
  slug: string;
  published: boolean;
  name: string;
  shortName: string | null;
  sportCode: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface Team {
  id: string;
  clubId: string;
  ageGroupId: string;
  ageGroupLabel: string;
  federationId: string | null;
  federationName: string | null;
  teamName: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export type ClubRecord = Club & { actions: string[]; teamActions: string[] };
export type TeamRecord = Team & { actions: string[] };

export interface SportType { id: string; code: string; label: string }
export interface AgeGroup {
  isActive: boolean;
  id: string; code: string; label: string; federationId: string | null; federationName: string | null;
  minAge: number | null; maxAge: number | null; genderCategory: 'open' | 'mixed' | 'female' | 'male';
}
export type AgeGroupDraft = Pick<AgeGroup, 'code' | 'label' | 'minAge' | 'maxAge' | 'genderCategory'> & { isActive?: boolean };

export interface AgeGroupUsage { teams: number; opponentTeams: number; federationRules: number; total: number }

export interface ClubDraft {
  name: string;
  shortName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
}

export type InheritanceMode = 'inherit' | 'override' | 'clear';
export interface TeamDraft {
  ageGroupId: string;
  teamName: string;
  titlePrefix: string;
  titleSuffix: string;
  titleOverride: string;
  shortNameOverride: string;
  branding: {
    logoMode: InheritanceMode;
    logoUrl: string;
    primaryColorMode: InheritanceMode;
    primaryColor: string;
    secondaryColorMode: InheritanceMode;
    secondaryColor: string;
  };
}

export interface TeamEntryChange {
  competitionSeasonId: string;
  selected: boolean;
}

export interface TeamEditorData extends TeamDraft {
  id: string;
  clubId: string;
  competitionEntries?: {
    canEdit: boolean;
    seasons: Season[];
    options: (TeamEntryChange & { seasonId: string; name: string; federationId: string | null })[];
  };
}

const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`API ${status}: ${code}`);
  }
}

export async function request<T>(path: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  const accessToken = getAccessToken();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    cache: 'no-store',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const message = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(response.status, message.error?.code ?? 'HTTP_ERROR');
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function emptyToNull(value: string) { return value.trim() ? value.trim() : null; }

export function normalizeClubDraft(draft: ClubDraft) {
  return {
    name: draft.name.trim(),
    shortName: emptyToNull(draft.shortName),
    logoUrl: emptyToNull(draft.logoUrl),
    primaryColor: emptyToNull(draft.primaryColor),
    secondaryColor: emptyToNull(draft.secondaryColor),
  };
}

export function normalizeTeamDraft(draft: TeamDraft) {
  const b = draft.branding;
  return {
    ageGroupId: draft.ageGroupId,
    teamName: draft.teamName.trim(),
    titlePrefix: emptyToNull(draft.titlePrefix),
    titleSuffix: emptyToNull(draft.titleSuffix),
    titleOverride: emptyToNull(draft.titleOverride),
    shortNameOverride: emptyToNull(draft.shortNameOverride),
    branding: {
      logoMode: b.logoMode,
      logoUrl: b.logoMode === 'override' ? emptyToNull(b.logoUrl) : null,
      primaryColorMode: b.primaryColorMode,
      primaryColor: b.primaryColorMode === 'override' ? emptyToNull(b.primaryColor) : null,
      secondaryColorMode: b.secondaryColorMode,
      secondaryColor: b.secondaryColorMode === 'override' ? emptyToNull(b.secondaryColor) : null,
    },
  };
}

export const catalogApi = {
  getClub: (clubId: string) => request<ClubRecord>(`/api/v1/admin/clubs/${encodeURIComponent(clubId)}`),
  listTeams: (clubId: string) =>
    request<Page<TeamRecord>>(`/api/v1/admin/clubs/${encodeURIComponent(clubId)}/teams?limit=100`),
  listSports: () => request<{ items: SportType[] }>('/api/v1/sport-types'),
  listAgeGroups: (sportTypeId: string, federationId?: string, includeInactive = false) =>
    request<{ items: AgeGroup[] }>(`/api/v1/age-groups?sportTypeId=${encodeURIComponent(sportTypeId)}` +
      (federationId ? `&federationId=${encodeURIComponent(federationId)}` : '') + (includeInactive ? '&includeInactive=true' : '')),
  getAgeGroupUsage: (id: string) =>
    request<AgeGroupUsage>(`/api/v1/admin/age-groups/${encodeURIComponent(id)}/usage`),
  deleteAgeGroup: (id: string) =>
    request<void>(`/api/v1/admin/age-groups/${encodeURIComponent(id)}`, 'DELETE'),
  createAgeGroup: (sportTypeId: string, federationId: string, draft: AgeGroupDraft) =>
    request<AgeGroup>(`/api/v1/admin/age-groups?sportTypeId=${encodeURIComponent(sportTypeId)}`, 'POST', { ...draft, federationId }),
  saveAgeGroup: (id: string, draft: AgeGroupDraft) =>
    request<AgeGroup>(`/api/v1/admin/age-groups/${encodeURIComponent(id)}`, 'PUT', draft),
  createClub: (sportTypeId: string, input: ClubDraft) =>
    request<Club>('/api/v1/admin/clubs', 'POST', { sportTypeId, ...normalizeClubDraft(input) }),
  saveClub: (id: string, input: ClubDraft) =>
    request<Club>(`/api/v1/admin/clubs/${encodeURIComponent(id)}`, 'PUT', normalizeClubDraft(input)),
  setClubPublication: (id: string, published: boolean) =>
    request<Club>(`/api/v1/admin/clubs/${encodeURIComponent(id)}/publication`, 'PUT', { published }),
  createTeam: (clubId: string, input: TeamDraft) =>
    request<Team>(`/api/v1/admin/clubs/${encodeURIComponent(clubId)}/teams`, 'POST', normalizeTeamDraft(input)),
  getTeamEditor: (id: string) =>
    request<TeamEditorData>(
      `/api/v1/admin/teams/${encodeURIComponent(id)}`,
    ),
  saveTeam: (id: string, input: TeamDraft, competitionEntryChanges: TeamEntryChange[]) =>
    request<Team>(`/api/v1/admin/teams/${encodeURIComponent(id)}`, 'PUT', {
      ...normalizeTeamDraft(input),
      ...(competitionEntryChanges.length ? { competitionEntryChanges } : {}),
    }),
};
