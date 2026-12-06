export interface Page<T> {
  items: T[];
  page: { limit: number; offset: number; nextOffset: number | null };
}

export interface Club {
  id: string;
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
  variantCode: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface ClubDraft {
  name: string;
  shortName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
}

const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`API ${status}: ${code}`);
  }
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(response.status, body.error?.code ?? 'HTTP_ERROR');
  }
  return (await response.json()) as T;
}

export const catalogApi = {
  listClubs: () => get<Page<Club>>('/api/v1/clubs?limit=100'),
  listTeams: (clubId: string) =>
    get<Page<Team>>(`/api/v1/clubs/${encodeURIComponent(clubId)}/teams?limit=100`),
};
