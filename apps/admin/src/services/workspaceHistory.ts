export type Section = 'dashboard' | 'teams' | 'players' | 'playerHistory' | 'coaches' | 'competitions' | 'games' | 'opponents' | 'seasons' | 'settings';
export type SettingsView = 'menu' | 'app' | 'club' | 'seasons' | 'requests' | 'federations' | 'statFields';
export type GameSection = 'details' | 'result' | 'statistics';
export const teamTabOrder = ['dashboard', 'games', 'playerStats', 'players'] as const;
export type TeamTab = typeof teamTabOrder[number];
export type CompetitionTab = 'games' | 'entries' | 'phases';

export interface WorkspaceView {
  clubId: string | null;
  section: Section;
  settings: SettingsView;
  teamId: string | null;
  teamTab: TeamTab;
  playerId: string | null;
  competitionId: string;
  competitionTab: CompetitionTab;
  competitionSeasonFilter: string;
  opponents: boolean;
  opponentId: string;
  opponentTeamId: string | null;
  gameId: string | null;
  gameSection: GameSection;
}

export function workspaceView(clubId: string | null, section: Section = 'dashboard'): WorkspaceView {
  return {
    clubId, section, settings: 'menu', teamId: null, teamTab: 'dashboard', playerId: null,
    competitionId: '', competitionTab: 'games', competitionSeasonFilter: '',
    opponents: false, opponentId: '', opponentTeamId: null, gameId: null, gameSection: 'details',
  };
}

const key = 'squadHubWorkspace';
interface Entry { owner: string; view: WorkspaceView; previous: WorkspaceView | null }
interface BrowserHistory {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  replaceState(data: unknown, unused: string): void;
  back(): void;
}
const sections = new Set<Section>(['dashboard', 'teams', 'players', 'playerHistory', 'coaches', 'competitions', 'games', 'opponents', 'seasons', 'settings']);
const settingsViews = new Set<SettingsView>(['menu', 'app', 'club', 'seasons', 'requests', 'federations', 'statFields']);
const teamTabs = new Set<TeamTab>(teamTabOrder);
function isView(value: unknown): value is WorkspaceView {
  if (!value || typeof value !== 'object') return false;
  const view = value as WorkspaceView;
  const nullableString = (id: unknown) => id === null || typeof id === 'string';
  return sections.has(view.section) && settingsViews.has(view.settings) && teamTabs.has(view.teamTab) &&
    nullableString(view.clubId) && nullableString(view.teamId) && nullableString(view.playerId) &&
    (view.opponentTeamId === undefined || nullableString(view.opponentTeamId)) &&
    (view.competitionTab === undefined || view.competitionTab === 'games' || view.competitionTab === 'entries' || view.competitionTab === 'phases') &&
    (view.competitionSeasonFilter === undefined || typeof view.competitionSeasonFilter === 'string') &&
    typeof view.competitionId === 'string' && typeof view.opponents === 'boolean' && typeof view.opponentId === 'string' && nullableString(view.gameId) &&
    (view.gameSection === 'details' || view.gameSection === 'result' || view.gameSection === 'statistics');
}
function same(first: WorkspaceView, second: WorkspaceView) {
  return (Object.keys(first) as (keyof WorkspaceView)[]).every((k) => first[k] === second[k]);
}

function normalize(value: WorkspaceView): WorkspaceView {
  const view = { ...value, opponentTeamId: value.opponentTeamId ?? null,
    competitionTab: value.competitionTab ?? 'games', competitionSeasonFilter: value.competitionSeasonFilter ?? '' };
  return view.section === 'games' && view.opponents
    ? { ...view, section: 'opponents', opponents: false }
    : view;
}

export function createWorkspaceHistory(browser: BrowserHistory) {
  function read(owner: string, state: unknown = browser.state): Entry | null {
    if (!state || typeof state !== 'object') return null;
    const entry = (state as Record<string, unknown>)[key] as Entry | undefined;
    if (!entry || entry.owner !== owner || !isView(entry.view)) return null;
    return { ...entry, view: normalize(entry.view), previous: isView(entry.previous) ? normalize(entry.previous) : null };
  }
  function write(method: 'pushState' | 'replaceState', entry: Entry) {
    const native = browser.state && typeof browser.state === 'object' ? browser.state : {};
    browser[method]({ ...native, [key]: entry }, '');
  }
  return {
    read,
    reset(owner: string, view: WorkspaceView) {
      write('replaceState', { owner, view, previous: null });
    },
    move(owner: string, view: WorkspaceView, mode: 'push' | 'replace' = 'push') {
      const current = read(owner);
      if (current && same(current.view, view)) return;
      write(mode === 'push' && current ? 'pushState' : 'replaceState', {
        owner, view, previous: mode === 'replace' ? current?.previous ?? null : current?.view ?? null,
      });
    },
    backTo(owner: string, view: WorkspaceView) {
      const current = read(owner);
      if (current?.previous && same(current.previous, view)) {
        browser.back();
        return true;
      }
      if (current && !same(current.view, view)) write('replaceState', { ...current, view });
      return false;
    },
  };
}
