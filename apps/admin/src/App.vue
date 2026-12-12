<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonSelect, IonSelectOption, IonApp, IonPage, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton,
  IonMenu, IonMenuToggle, IonSplitPane, IonContent, IonList, IonItem, IonLabel, IonIcon, IonButton,
  IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonSpinner,
  IonChip, IonSearchbar, IonToast, IonPopover, IonSegment, IonSegmentButton,
} from '@ionic/vue';
import {
  peopleOutline, shieldOutline, calendarOutline, trophyOutline, settingsOutline,
  businessOutline, chevronForwardOutline, refreshOutline, pencilOutline, phonePortraitOutline,
  cloudOfflineOutline, addOutline, basketballOutline, logOutOutline, swapHorizontalOutline, gridOutline, arrowBackOutline, personOutline, timeOutline, statsChartOutline,
} from 'ionicons/icons';
import { computed, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { createWorkspaceHistory, teamTabOrder, workspaceView, type CompetitionTab, type GameSection, type Section, type SettingsView, type WorkspaceView } from './services/workspaceHistory.js';
import { setAppLocale } from './i18n/index.js';
import { useAppUpdate } from './services/appUpdate.js';
import TeamPhoto from './components/TeamPhoto.vue';
import ClubListLogo from './components/ClubListLogo.vue';
import ClubEditor from './components/ClubEditor.vue';
import TeamEditor from './components/TeamEditor.vue';
import DetailHeader from './components/DetailHeader.vue';
import GamesManager from './components/GamesManager.vue';
import OpponentDirectory from './components/OpponentDirectory.vue';
import StatSettings from './components/StatSettings.vue';
import CompetitionsManager from './components/CompetitionsManager.vue';
import FederationsManager from './components/FederationsManager.vue';
import PlayersManager from './components/PlayersManager.vue';
import TeamRoster from './components/TeamRoster.vue';
import SeasonsManager from './components/SeasonsManager.vue';
import PlayerRequests from './components/PlayerRequests.vue';
import PlayerTeamHistory from './components/PlayerTeamHistory.vue';
import CoachesManager from './components/CoachesManager.vue';
import { ApiError, catalogApi, type ClubRecord, type TeamRecord, type ClubDraft, type TeamDraft, type SportType, type AgeGroup } from './services/catalogApi.js';
import {
  authProfile, authError, authLoading, signIn, signOut, initializeAuth,
  isAuthConfigured, refreshClubRoles, usesGoogleLogin, type AdminProfile,
} from './services/auth.js';

const { t, locale } = useI18n({ useScope: 'global' });
const { updateAvailable, updateApp } = useAppUpdate();

const view = shallowRef(workspaceView(null));
const browserHistory = createWorkspaceHistory(window.history);
const section = computed(() => view.value.section);
const settingsView = computed(() => view.value.settings);
const rosterTeamId = computed(() => view.value.teamId);
const teamDetailTab = computed(() => view.value.teamTab);
function selectTeamDetailTab(value: unknown) {
  const tab = teamTabOrder.find((tab) => tab === value);
  if (tab && !view.value.gameId && !view.value.playerId) {
    move({ ...view.value, teamTab: tab, playerId: null }, 'replace');
  }
}
let swipeOrigin: { x: number; y: number } | null = null;
function startTeamSwipe(event: TouchEvent) {
  swipeOrigin = null;
  if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
  // The chart, table and form controls own gestures inside their bounds.
  if (event.target.closest('.stats-chart, .stats-scroll, .stats-table, ion-modal, ion-select, input, button, ion-button')) return;
  const touch = event.touches[0];
  swipeOrigin = { x: touch.clientX, y: touch.clientY };
}
function endTeamSwipe(event: TouchEvent) {
  const start = swipeOrigin;
  swipeOrigin = null;
  if (!start || event.touches.length || event.changedTouches.length !== 1) return;
  const dx = event.changedTouches[0].clientX - start.x;
  const dy = event.changedTouches[0].clientY - start.y;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  selectTeamDetailTab(teamTabOrder[teamTabOrder.indexOf(teamDetailTab.value) + (dx < 0 ? 1 : -1)]);
}
const clubs = ref<ClubRecord[]>([]);
const teams = ref<TeamRecord[]>([]);
const sports = ref<SportType[]>([]);
const ageGroups = ref<AgeGroup[]>([]);
const activeClubId = ref<string | null>(null);
const workspaceClubId = computed(() => view.value.clubId);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const offline = ref(!navigator.onLine);
const search = ref('');
const clubModalOpen = ref(false);
const editedClub = ref<ClubRecord | null>(null);
const teamModalOpen = ref(false);
const teamNameError = ref('');
const editedTeam = ref<string | null>(null);
const teamInitial = ref<TeamDraft | null>(null);
const toast = ref('');
const refreshVersion = ref(0);
async function refreshWorkspace() {
  const context = workspaceClubId.value;
  await loadClubs();
  if (context && workspaceClubId.value === context) {
    if (teamSections.includes(section.value)) await selectClub(context);
    refreshVersion.value++;
  }
}

const menuEntries = computed<{ section: Section; label: string; icon: string }[]>(() => [
  { section: 'dashboard', label: t('ui.dashboard'), icon: gridOutline },
  { section: 'teams', label: t('ui.ownTeams'), icon: peopleOutline },
  { section: 'players', label: t('ui.playerDirectory'), icon: shieldOutline },
  { section: 'coaches', label: t('ui.coaches'), icon: peopleOutline },
  { section: 'competitions', label: t('ui.competitions'), icon: trophyOutline },
  { section: 'opponents', label: t('ui.clubsTeams'), icon: businessOutline },
  { section: 'playerHistory', label: t('ui.playerTeamHistory'), icon: timeOutline },
  { section: 'seasons', label: t('ui.seasons'), icon: calendarOutline },
  { section: 'games', label: t('ui.games'), icon: calendarOutline },
  { section: 'settings', label: t('ui.settings'), icon: settingsOutline },
]);
const canConfigureStats = computed(() => Boolean(workspaceClubId.value &&
  (authProfile.value?.systemAdmin ||
    authProfile.value?.clubRoles.some((role) => role.clubId === workspaceClubId.value && role.role === 'manager'))));
const rosterTeam = computed(() => teams.value.find((team) => team.id === rosterTeamId.value));
const teamDetail = computed(() => section.value === 'teams' ? rosterTeam.value : undefined);
const profileTitle = useTemplateRef<HTMLElement>('profileTitle');
const teamNameInNav = ref(false);
const photoRevision = ref(0);
watch(profileTitle, async (title, _previous, onCleanup) => {
  teamNameInNav.value = false;
  if (!title) return;
  let active = true;
  let observer: IntersectionObserver | undefined;
  onCleanup(() => { active = false; observer?.disconnect(); });
  const root = await title.closest('ion-content')?.getScrollElement();
  if (!active || !root) return;
  observer = new IntersectionObserver(([entry]) => {
    teamNameInNav.value = !!entry.rootBounds && entry.boundingClientRect.bottom <= entry.rootBounds.top;
  }, { root, threshold: [0, 1] });
  observer.observe(title);
}, { flush: 'post' });

const childDetail = computed(() => Boolean(workspaceClubId.value && (
  (section.value === 'competitions' && view.value.competitionId) ||
  (section.value === 'opponents' && view.value.opponentId)
)));
const sectionTitle = computed(() => {
  if (!workspaceClubId.value) return 'SquadHub';
  if (section.value === 'settings') {
    if (settingsView.value === 'app') return t('ui.appSettings');
    if (settingsView.value === 'club') return t('ui.club');
    if (settingsView.value === 'seasons') return t('ui.seasons');
    if (settingsView.value === 'statFields') return t('ui.statSettings');
    if (settingsView.value === 'federations') return t('ui.federations');
    if (settingsView.value === 'requests') return t('ui.playerRequests');
  }
  return menuEntries.value.find((entry) => entry.section === section.value)?.label ?? 'SquadHub';
});
const workspaceRole = computed(() => {
  if (authProfile.value?.systemAdmin) return t('ui.accountSystemAdmin');
  const role = authProfile.value?.clubRoles.find((membership) => membership.clubId === workspaceClubId.value)?.role;
  return role === 'manager' ? t('ui.accountManager') : role === 'editor' ? t('ui.accountEditor') : '';
});
const activeClub = computed(() => clubs.value.find((club) => club.id === activeClubId.value) ?? null);
const filteredTeams = computed(() => teams.value.filter((team) =>
  `${team.name} ${team.shortName}`.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()),
));
const canCreateTeam = computed(() => Boolean(activeClub.value?.teamActions.includes('team.create')));

const lastClubKey = (userId: string) => 'squadhub2.lastClub.' + userId;

async function loadClubs() {
  const id = workspaceClubId.value;
  const userId = authProfile.value?.userId;
  if (!id || !userId) return;
  busy.value = true;
  error.value = '';
  try {
    const club = await catalogApi.getClub(id);
    if (workspaceClubId.value === id && authProfile.value?.userId === userId) {
      clubs.value = [club];
      window.localStorage.setItem(lastClubKey(userId), id);
    }
  } catch (cause) {
    if (workspaceClubId.value === id && authProfile.value?.userId === userId) {
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
        if (window.localStorage.getItem(lastClubKey(userId)) === id) window.localStorage.removeItem(lastClubKey(userId));
        move(workspaceView(null), 'replace');
      }
      error.value = cause instanceof Error ? cause.message : t('ui.clubLoadFailed');
    }
  } finally {
    if (workspaceClubId.value === id && authProfile.value?.userId === userId) busy.value = false;
  }
}

const teamSections: Section[] = ['teams', 'coaches', 'competitions', 'games', 'seasons', 'settings'];

function applyView(next: WorkspaceView) {
  const previous = view.value;
  const changedClub = next.clubId !== previous.clubId;
  const changedSection = next.section !== previous.section;
  view.value = next;
  if (changedClub || changedSection) {
    search.value = '';
    error.value = '';
    clubModalOpen.value = false;
    teamModalOpen.value = false;
  }
  if (changedClub) {
    activeClubId.value = null;
    clubs.value = [];
    teams.value = [];
    ageGroups.value = [];
    toast.value = '';
    busy.value = false;
    const id = next.clubId;
    if (id) void loadClubs().then(() => {
      if (workspaceClubId.value === id && teamSections.includes(section.value) && clubs.value.length) {
        void selectClub(id);
      }
    });
  } else if (changedSection && next.clubId && teamSections.includes(next.section) && clubs.value.length) {
    void selectClub(next.clubId);
  }
}

function canRestore(next: WorkspaceView) {
  const profile = authProfile.value;
  return !!profile && (!next.clubId || profile.systemAdmin ||
    profile.clubRoles.some((role) => role.clubId === next.clubId));
}

function initialWorkspace(profile: AdminProfile) {
  const lastClub = window.localStorage.getItem(lastClubKey(profile.userId));
  if (lastClub && canRestore(workspaceView(lastClub))) return workspaceView(lastClub);
  return workspaceView(profile.clubRoles.length === 1 ? profile.clubRoles[0].clubId : null);
}

function move(next: WorkspaceView, mode: 'push' | 'replace' = 'push') {
  const profile = authProfile.value;
  if (!profile || !canRestore(next)) return;
  browserHistory.move(profile.userId, next, mode);
  applyView(next);
}

function backTo(next: WorkspaceView) {
  const profile = authProfile.value;
  if (!profile || !canRestore(next)) return;
  if (!browserHistory.backTo(profile.userId, next)) applyView(next);
}

function restoreHistory(event: PopStateEvent) {
  const profile = authProfile.value;
  if (!profile) return;
  const record = browserHistory.read(profile.userId, event.state);
  if (record && canRestore(record.view)) applyView(record.view);
  else {
    const root = initialWorkspace(profile);
    browserHistory.reset(profile.userId, root);
    applyView(root);
  }
}

function selectWorkspace(clubId: string | null) {
  move(workspaceView(clubId));
}

watch(authProfile, (profile, previous) => {
  if (!profile) { applyView(workspaceView(null)); return; }
  if (profile.userId === previous?.userId && canRestore(view.value)) return;
  const record = browserHistory.read(profile.userId);
  const retained = record && record.view.clubId && canRestore(record.view);
  const next = retained ? record.view : initialWorkspace(profile);
  if (!retained) browserHistory.reset(profile.userId, next);
  applyView(next);
  void loadSports().then(() => {
    if (workspaceClubId.value && teamSections.includes(section.value) && clubs.value.length && !ageGroups.value.length) {
      void selectClub(workspaceClubId.value);
    }
  });
});

async function loadSports() {
  try {
    sports.value = (await catalogApi.listSports()).items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.sportsLoadFailed');
  }
}

async function selectClub(id: string) {
  activeClubId.value = id;
  busy.value = true;
  error.value = '';
  const club = clubs.value.find((c) => c.id === id);
  const sport = sports.value.find((s) => s.code === club?.sportCode);
  try {
    const [newTeams, newGroups] = await Promise.all([
      catalogApi.listTeams(id),
      sport ? catalogApi.listAgeGroups(sport.id, undefined, true) : Promise.resolve({ items: [] }),
    ]);
    if (workspaceClubId.value !== id) return;
    teams.value = newTeams.items;
    ageGroups.value = newGroups.items;
  } catch (cause) {
    if (workspaceClubId.value === id) {
      error.value = cause instanceof Error ? cause.message : t('ui.teamsLoadFailed');
    }
  } finally {
    if (workspaceClubId.value === id) busy.value = false;
  }
}

function navigate(next: Section) {
  move(workspaceView(workspaceClubId.value, next));
}
function openTeam(id: string) {
  move({ ...view.value, teamId: id, teamTab: 'dashboard', playerId: null });
}
function closeTeam() {
  backTo(workspaceView(workspaceClubId.value, 'teams'));
}
function changeSettings(next: SettingsView) {
  const target = { ...view.value, settings: next };
  if (next === 'menu') backTo(target); else move(target);
}
function selectPlayerProfile(id: string | null) {
  const target = { ...view.value, playerId: id };
  if (id) move(target); else backTo(target);
}
function selectCompetition(id: string) {
  const target = { ...view.value, competitionId: id, competitionTab: 'games' as const };
  if (id) move(target); else backTo(target);
}
function selectCompetitionTab(tab: CompetitionTab) {
  move({ ...view.value, competitionTab: tab }, 'replace');
}
function selectCompetitionSeason(id: string) {
  move({ ...view.value, competitionSeasonFilter: id }, 'replace');
}

function selectGame(id: string | null, gameSection: GameSection = 'details') {
  const target = { ...view.value, gameId: id, gameSection };
  if (!id) backTo(target);
  else move(target, view.value.gameId === id ? 'replace' : 'push');
}
function selectOpponent(id: string) {
  const target = { ...view.value, opponentId: id, opponentTeamId: null };
  if (id) move(target); else backTo(target);
}

function selectOpponentTeam(id: string | null) {
  const target = { ...view.value, opponentTeamId: id };
  if (id) move(target); else backTo(target);
}

function showClubEditor(club: ClubRecord | null) {
  if (club && !club.actions.includes('club.update')) return;
  if (!club && !authProfile.value?.systemAdmin) return;
  editedClub.value = club;
  clubModalOpen.value = true;
}

async function saveClub({ sportTypeId, draft }: { sportTypeId: string; draft: ClubDraft }) {
  saving.value = true;
  try {
    if (editedClub.value) {
      const result = await catalogApi.saveClub(editedClub.value.id, draft);
      const membership = authProfile.value?.clubRoles.find((role) => role.clubId === result.id);
      if (membership) {
        membership.clubName = result.name;
        membership.logoUrl = result.logoUrl;
      }
      clubModalOpen.value = false;
      toast.value = t('ui.clubSaved');
      await loadClubs();
      if (result.id === activeClubId.value) await selectClub(result.id);
      return;
    }

    const profile = authProfile.value;
    const club = await catalogApi.createClub(sportTypeId, draft);
    clubModalOpen.value = false;
    if (authProfile.value !== profile) return;
    try {
      await refreshClubRoles();
    } catch {
      toast.value = t('ui.clubCreatedReload');
      return;
    }
    if (authProfile.value !== profile) return;
    selectWorkspace(club.id);
    toast.value = t('ui.clubCreated');
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : t('ui.clubSaveFailed');
  } finally {
    saving.value = false;
  }
}

async function setPublication(club: ClubRecord) {
  saving.value = true;
  try {
    const updated = await catalogApi.setClubPublication(club.id, !club.published);
    if (workspaceClubId.value === club.id) clubs.value = [{ ...club, ...updated }];
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : t('ui.publishFailed');
  } finally {
    saving.value = false;
  }
}

async function showTeamEditor(team: TeamRecord | null) {
  const clubId = activeClubId.value;
  if (!clubId) return;
  if (team && !team.actions.includes('team.update')) return;
  if (!team && !canCreateTeam.value) return;
  await selectClub(workspaceClubId.value!);
  if (!team && !ageGroups.value.some((group) => group.federationId && group.isActive)) {
    toast.value = t('ui.ageGroupRequired');
    return;
  }
  editedTeam.value = team?.id ?? null;
  try {
    teamInitial.value = team ? await catalogApi.getTeamEditor(team.id) : null;
    teamNameError.value = '';
    teamModalOpen.value = true;
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : t('ui.teamsLoadFailed');
  }
}

async function saveTeam(draft: TeamDraft) {
  const clubId = activeClubId.value;
  if (!clubId) return;
  teamNameError.value = '';
  saving.value = true;
  try {
    if (editedTeam.value) {
      await catalogApi.saveTeam(editedTeam.value, draft);
      if (draft.photo !== undefined) photoRevision.value++;
    } else {
      await catalogApi.createTeam(clubId, draft);
    }
    teamModalOpen.value = false;
    toast.value = t('ui.teamSaved');
    await selectClub(clubId);
  } catch (cause) {
    if (cause instanceof ApiError && cause.code === 'TEAM_NAME_EXISTS') {
      teamNameError.value = t('ui.teamNameExists');
    } else {
      toast.value = cause instanceof Error ? cause.message : t('ui.teamSaveFailed');
    }
  } finally {
    saving.value = false;
  }
}

function setOnlineStatus() { offline.value = !navigator.onLine; }

onMounted(() => {
  window.addEventListener('popstate', restoreHistory);
  window.addEventListener('online', setOnlineStatus);
  window.addEventListener('offline', setOnlineStatus);
  void initializeAuth();
});
onUnmounted(() => {
  window.removeEventListener('popstate', restoreHistory);
  window.removeEventListener('online', setOnlineStatus);
  window.removeEventListener('offline', setOnlineStatus);
});
</script>

<template>
  <IonApp>
    <IonSplitPane content-id="squadhub-main" :when="workspaceClubId ? '(min-width: 980px)' : false">
      <IonMenu v-if="workspaceClubId" content-id="squadhub-main" side="start" type="overlay" class="app-menu">
        <IonHeader class="ion-no-border">
          <IonToolbar class="menu-title">
            <div class="brand-lockup">
              <span class="brand-mark" aria-hidden="true"><IonIcon :icon="basketballOutline" /></span>
              <span>Squad<span class="brand-accent">Hub</span></span>
            </div>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <div v-if="clubs[0]" class="menu-club">
            <IonIcon :icon="businessOutline" aria-hidden="true" />
            <span>{{ clubs[0].name }}</span>
          </div>
          <IonList lines="none" class="menu-links">
            <IonMenuToggle v-for="entry in menuEntries" :key="entry.section" :auto-hide="false">
              <IonItem button :detail="false" :class="{ 'selected-menu-item': section === entry.section }"
                :aria-current="section === entry.section ? 'page' : undefined" @click="navigate(entry.section)">
                <IonIcon :icon="entry.icon" slot="start" />
                <IonLabel>{{ entry.label }}</IonLabel>
              </IonItem>
            </IonMenuToggle>
          </IonList>
          <div class="menu-foot">{{ t('ui.appFooter') }}</div>
        </IonContent>
      </IonMenu>

      <IonPage id="squadhub-main">
        <IonHeader id="workspace-header" class="workspace-header ion-no-border">
          <DetailHeader v-if="teamDetail" :title="teamDetail.name" :hide-title="!teamNameInNav"
            :edit-label="teamDetail.actions.includes('team.update') ? t('ui.teamEdit') : undefined"
            @back="closeTeam" @edit="showTeamEditor(teamDetail)">
            <template v-if="teamNameInNav" #leading>
              <span aria-hidden="true" class="club-mark small" :style="{ backgroundColor: teamDetail.primaryColor ?? '#283a52' }">
                <img v-if="teamDetail.logoUrl" :src="teamDetail.logoUrl" alt="" />
                <span v-else>{{ (teamDetail.teamName || teamDetail.name).slice(0, 2).toUpperCase() }}</span>
              </span>
            </template>
          </DetailHeader>
          <IonToolbar v-show="!teamDetail && !childDetail">
            <IonButtons v-if="workspaceClubId" slot="start"><IonMenuButton /></IonButtons>
            <IonTitle role="heading" aria-level="1">{{ sectionTitle }}</IonTitle>
            <IonButtons slot="end">
              <IonButton v-if="workspaceClubId" :aria-label="t('ui.reloadData')" :disabled="busy || saving" @click="refreshWorkspace">
                <IonIcon slot="icon-only" :icon="refreshOutline" />
              </IonButton>
              <IonButton v-if="authProfile" id="account-menu-trigger" class="account-trigger"
                :aria-label="t('ui.accountMenu')" aria-haspopup="dialog">
                <span class="account-avatar" aria-hidden="true"><IonIcon :icon="personOutline" /></span>
              </IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>

        <IonPopover v-if="authProfile" trigger="account-menu-trigger" side="bottom" alignment="end"
          :dismiss-on-select="true" class="account-popover" :aria-label="t('ui.accountMenu')">
          <IonContent>
            <div class="account-menu-heading">
              <span class="account-avatar" aria-hidden="true"><IonIcon :icon="personOutline" /></span>
              <div>
                <strong>{{ t('ui.accountProfile') }}</strong>
                <div v-if="workspaceRole || clubs[0]" class="account-context">
                  <span v-if="clubs[0]">{{ clubs[0].name }}</span>
                  <span v-if="workspaceRole">{{ workspaceRole }}</span>
                </div>
              </div>
            </div>
            <IonList lines="none">
              <IonItem v-if="workspaceClubId && (authProfile.systemAdmin || authProfile.clubRoles.length > 1)"
                button :detail="false" :disabled="busy || saving" @click="selectWorkspace(null)">
                <IonIcon slot="start" :icon="swapHorizontalOutline" aria-hidden="true" />
                <IonLabel>{{ authProfile.systemAdmin ? t('ui.clubs') : t('ui.switchClub') }}</IonLabel>
              </IonItem>
              <IonItem button :detail="false" @click="signOut">
                <IonIcon slot="start" :icon="logOutOutline" aria-hidden="true" />
                <IonLabel>{{ t('ui.signOut') }}</IonLabel>
              </IonItem>
            </IonList>
          </IonContent>
        </IonPopover>

        <IonContent class="workspace-content">
          <template v-if="teamDetail">
            <TeamPhoto :key="teamDetail.id + ':' + photoRevision" :club-id="teamDetail.clubId"
              :team-id="teamDetail.id" :editable="false" banner />
            <h1 ref="profileTitle" :key="teamDetail.id" class="team-profile-name" :aria-hidden="teamNameInNav">{{ teamDetail.name }}</h1>
          </template>
          <div v-if="teamDetail" class="team-detail-tabs">
            <IonSegment :scrollable="true" :value="teamDetailTab" @ionChange="selectTeamDetailTab($event.detail.value)">
              <IonSegmentButton value="dashboard"><IonLabel>{{ t('ui.teamDashboardTab') }}</IonLabel></IonSegmentButton>
              <IonSegmentButton value="games"><IonLabel>{{ t('ui.games') }}</IonLabel></IonSegmentButton>
              <IonSegmentButton value="playerStats"><IonLabel>{{ t('ui.teamPlayerStatsTab') }}</IonLabel></IonSegmentButton>
              <IonSegmentButton value="players"><IonLabel>{{ t('ui.teamPlayersTab') }}</IonLabel></IonSegmentButton>
            </IonSegment>
          </div>
          <main :key="String(workspaceClubId) + ':' + refreshVersion" class="workspace"
            :class="{ 'has-app-update': updateAvailable }">
            <div v-if="offline" class="notice" role="status">
              <IonIcon :icon="cloudOfflineOutline" /> {{ t('ui.offline') }}
            </div>
            <div v-if="authError" class="notice danger" role="alert">{{ authError }}</div>
            <div v-if="!authLoading && !isAuthConfigured()" class="notice" role="status">
              {{ t('ui.authNotConfigured') }}
            </div>
            <div v-if="error" class="notice danger" role="alert">{{ error }}</div>
            <div v-if="busy" class="busy"><IonSpinner name="crescent" /> {{ t('ui.loadingData') }}</div>

            <template v-if="!authProfile">
              <IonCard v-if="isAuthConfigured()" class="welcome-card">
                <IonCardHeader><IonCardTitle>{{ t('ui.signIn') }}</IonCardTitle></IonCardHeader>
                <IonCardContent>
                  <IonButton :disabled="authLoading || offline" @click="signIn">
                    {{ usesGoogleLogin() ? t('ui.googleSignIn') : t('ui.signIn') }}
                  </IonButton>
                </IonCardContent>
              </IonCard>
            </template>

            <template v-else-if="!workspaceClubId">
              <h2 v-if="authProfile.clubRoles.length">{{ t('ui.selectClub') }}</h2>
              <p v-else>{{ t('ui.noAssignedClub') }}</p>
              <IonList v-if="authProfile.clubRoles.length" class="records-list">
                <IonItem v-for="membership in authProfile.clubRoles" :key="membership.clubId"
                  button @click="selectWorkspace(membership.clubId)">
                  <ClubListLogo slot="start" :name="membership.clubName" :logo-url="membership.logoUrl" />
                  <IonLabel>{{ membership.clubName }}</IonLabel>
                </IonItem>
              </IonList>
              <IonButton v-if="authProfile.systemAdmin" @click="showClubEditor(null)">
                <IonIcon :icon="addOutline" slot="start" /> {{ t('ui.clubCreate') }}
              </IonButton>
            </template>

            <template v-else-if="section === 'dashboard'">
              <IonCard class="dashboard-placeholder">
                <IonCardContent>
                  <span class="heading-icon" aria-hidden="true"><IonIcon :icon="trophyOutline" /></span>
                  <div>
                    <h2>{{ t('ui.dashboardResults') }}</h2>
                    <p>{{ t('ui.dashboardResultsPending') }}</p>
                  </div>
                </IonCardContent>
              </IonCard>
            </template>

            <template v-else-if="section === 'settings' && settingsView === 'app'">
              <div class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <IonList class="records-list settings-list">
                <IonItem>
                  <IonSelect interface="popover" :label="t('ui.language')" :value="locale"
                    @ionChange="setAppLocale(String($event.detail.value ?? 'en'))">
                    <IonSelectOption value="de">{{ t('ui.german') }}</IonSelectOption>
                    <IonSelectOption value="en">{{ t('ui.english') }}</IonSelectOption>
                    <IonSelectOption value="sv">{{ t('ui.swedish') }}</IonSelectOption>
                  </IonSelect>
                </IonItem>
              </IonList>
            </template>

            <template v-else-if="section === 'settings' && settingsView === 'club'">
              <div class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <div class="cards-grid">
                <IonCard v-for="club in clubs" :key="club.id" class="record-card">
                  <IonCardHeader>
                    <div class="record-header">
                      <div class="club-mark" :style="{ backgroundColor: club.primaryColor ?? '#283a52' }">
                        <img v-if="club.logoUrl" :src="club.logoUrl" alt="" />
                        <span v-else>{{ club.shortName ?? club.name.substring(0, 2) }}</span>
                      </div>
                      <div>
                        <IonCardTitle>{{ club.name }}</IonCardTitle>
                        <IonChip>{{ club.sportCode }}</IonChip>
                      </div>
                    </div>
                  </IonCardHeader>
                  <IonCardContent>
                    <div class="card-actions">
                      <IonButton fill="outline" size="small" @click="navigate('teams')">
                        {{ t('ui.teams') }} <IonIcon :icon="chevronForwardOutline" slot="end" />
                      </IonButton>
                      <IonButton v-if="club.actions.includes('club.update')" fill="clear" size="small"
                        @click="showClubEditor(club)">
                        <IonIcon :icon="pencilOutline" slot="start" /> {{ t('ui.edit') }}
                      </IonButton>
                    </div>
                    <p>{{ t('ui.publicSlug') }} <code>{{ club.slug }}</code></p>
                    <p v-if="club.published">{{ t('ui.publishedTeams') }}</p>
                    <p v-else>{{ t('ui.publicationInfo') }}</p>
                    <IonButton v-if="club.actions.includes('club.publish')" fill="outline" :disabled="saving"
                      @click="setPublication(club)">
                      {{ club.published ? t('ui.unpublish') : t('ui.publish') }}
                    </IonButton>
                  </IonCardContent>
                </IonCard>
              </div>
            </template>

            <template v-else-if="section === 'teams' && rosterTeam && clubs[0]">
              <div class="team-tab-panel" @touchstart.passive="startTeamSwipe" @touchend.passive="endTeamSwipe"
                @touchcancel="swipeOrigin = null">
                <GamesManager v-if="teamDetailTab === 'games'" :key="rosterTeam.id" :club-id="clubs[0].id"
                  :team-id="rosterTeam.id" :sport-code="clubs[0].sportCode"
                  :game-id="view.gameId" :opened-game-section="view.gameSection" @select-game="selectGame" />
                <TeamRoster v-else :key="rosterTeam.id" :team-id="rosterTeam.id" :tab="teamDetailTab"
                :club-id="clubs[0].id" :sport-code="clubs[0].sportCode" :teams="teams"
                :profile-player-id="view.playerId" @select-profile="selectPlayerProfile" />
              </div>
            </template>

            <template v-else-if="section === 'teams'">
              <div class="team-toolbar records-toolbar">
                <IonSearchbar v-model="search" :placeholder="t('ui.teamsSearch')" :debounce="250" />
                <IonButton v-if="canCreateTeam" @click="showTeamEditor(null)">
                  <IonIcon :icon="addOutline" slot="start" /> {{ t('ui.team') }}
                </IonButton>
              </div>
              <div v-if="!busy && !filteredTeams.length" class="empty">{{ t('ui.noActiveTeams') }}</div>
              <IonList v-else class="records-list">
                <IonItem v-for="team in filteredTeams" :key="team.id" button :detail="true" @click="openTeam(team.id)">
                  <div class="club-mark small" slot="start" aria-hidden="true" :style="{ backgroundColor: team.primaryColor ?? '#283a52' }">
                    <img v-if="team.logoUrl" :src="team.logoUrl" alt="" />
                    <span v-else>{{ (team.teamName || team.name).slice(0, 2).toUpperCase() }}</span>
                  </div>
                  <IonLabel class="ion-text-wrap">
                    <h2>{{ team.name }}</h2>
                    <p>{{ team.shortName }} · {{ t('ui.ageGroup') }} {{ team.ageGroupLabel }} · {{ team.federationName || t('ui.ageGroupUnassigned') }}</p>
                  </IonLabel>
                </IonItem>
              </IonList>
            </template>

            <template v-else-if="section === 'players'">
              <PlayersManager v-if="workspaceClubId && clubs[0]" :club-id="workspaceClubId"
                :sport-code="clubs[0].sportCode" :teams="teams" :open-player-id="view.playerId"
                @select-profile="selectPlayerProfile" @close-profile="selectPlayerProfile(null)" />
            </template>

            <template v-else-if="section === 'playerHistory'">
              <PlayerTeamHistory v-if="clubs[0]" :key="clubs[0].id" :club-id="clubs[0].id"
                :sport-code="clubs[0].sportCode" />
            </template>

            <template v-else-if="section === 'coaches'">
              <CoachesManager v-if="workspaceClubId && clubs[0]" :club-id="workspaceClubId"
                :sport-code="clubs[0].sportCode" :teams="teams" />
            </template>

            <template v-else-if="section === 'competitions'">
              <CompetitionsManager v-if="workspaceClubId && clubs[0]" :club-id="workspaceClubId"
                :teams="teams" :sport-code="clubs[0].sportCode" :competition-id="view.competitionId"
                :opened-tab="view.competitionTab" :season-filter="view.competitionSeasonFilter"
                :sport-type-id="sports.find((sport) => sport.code === clubs[0].sportCode)?.id ?? ''"
                @select-competition="selectCompetition" @select-tab="selectCompetitionTab"
                @select-season="selectCompetitionSeason" />
            </template>

            <template v-else-if="section === 'opponents'">
              <OpponentDirectory v-if="workspaceClubId" :key="workspaceClubId" :club-id="workspaceClubId"
                :can-manage="canConfigureStats" :opponent-id="view.opponentId" :team-id="view.opponentTeamId"
                :sport-code="clubs[0]?.sportCode ?? ''" @select-opponent="selectOpponent" @select-team="selectOpponentTeam" />
            </template>

            <template v-else-if="section === 'games'">
              <GamesManager v-if="workspaceClubId && clubs[0]" :club-id="workspaceClubId"
                :sport-code="clubs[0].sportCode"
                :game-id="view.gameId" :opened-game-section="view.gameSection"
                @select-game="selectGame" />
            </template>

            <template v-else-if="(section === 'seasons' || (section === 'settings' && settingsView === 'seasons')) && clubs[0]">
              <div v-if="section === 'settings'" class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <SeasonsManager :key="clubs[0].sportCode" :sport-code="clubs[0].sportCode"
                :sport-type-id="sports.find((sport) => sport.code === clubs[0].sportCode)?.id ?? ''" />
            </template>

            <template v-else-if="section === 'settings' && settingsView === 'statFields' && workspaceClubId && canConfigureStats">
              <div class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <StatSettings :key="workspaceClubId" :club-id="workspaceClubId" />
            </template>

            <template v-else-if="section === 'settings' && settingsView === 'federations' && clubs[0]">
              <div class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <FederationsManager :sport-code="clubs[0].sportCode" :club-id="clubs[0].id" :system-admin="!!authProfile?.systemAdmin" :can-manage="canConfigureStats" v-if="sports.some((sport) => sport.code === clubs[0].sportCode)"
                :key="clubs[0].sportCode"
                :sport-type-id="sports.find((sport) => sport.code === clubs[0].sportCode)?.id ?? ''" />
            </template>

            <template v-else-if="section === 'settings' && settingsView === 'requests' && clubs[0]">
              <div class="settings-back">
                <IonButton fill="clear" @click="changeSettings('menu')">
                  <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.settings') }}
                </IonButton>
              </div>
              <PlayerRequests :key="clubs[0].id" :club-id="clubs[0].id" :teams="teams" />
            </template>

            <template v-else-if="section === 'settings'">
              <IonList class="records-list settings-list">
                <IonItem button :detail="true" @click="changeSettings('app')">
                  <IonIcon :icon="phonePortraitOutline" slot="start" aria-hidden="true" />
                  <IonLabel><h2>{{ t('ui.appSettings') }}</h2><p>{{ t('ui.language') }}</p></IonLabel>
                </IonItem>
                <IonItem button :detail="true" @click="changeSettings('club')">
                  <IonIcon :icon="businessOutline" slot="start" aria-hidden="true" />
                  <IonLabel><h2>{{ t('ui.club') }}</h2><p>{{ t('ui.clubSettingsHint') }}</p></IonLabel>
                </IonItem>

                <IonItem v-if="canConfigureStats" button :detail="true" @click="changeSettings('statFields')">
                  <IonIcon :icon="statsChartOutline" slot="start" aria-hidden="true" />
                  <IonLabel><h2>{{ t('ui.statSettings') }}</h2><p>{{ t('ui.statSettingsHint') }}</p></IonLabel>
                </IonItem>
                <IonItem button :detail="true" @click="changeSettings('federations')">
                  <IonIcon :icon="shieldOutline" slot="start" aria-hidden="true" />
                  <IonLabel><h2>{{ t('ui.federations') }}</h2><p>{{ t('ui.federationCutoffHint') }}</p></IonLabel>
                </IonItem>
                <IonItem button :detail="true" @click="changeSettings('requests')">
                  <IonIcon :icon="shieldOutline" slot="start" aria-hidden="true" />
                  <IonLabel><h2>{{ t('ui.playerRequests') }}</h2><p>{{ t('ui.playerRequestsHint') }}</p></IonLabel>
                </IonItem>
              </IonList>
            </template>
          </main>
        </IonContent>

        <ClubEditor :is-open="clubModalOpen" :club="editedClub" :sports="sports"
          :saving="saving" @dismiss="clubModalOpen = false" @save="saveClub" />
        <TeamEditor :is-open="teamModalOpen" :is-new="!editedTeam" :initial="teamInitial" :club="activeClub"
          :team="teams.find((team) => team.id === editedTeam) ?? null"
          :age-groups="ageGroups" :saving="saving" :name-error="teamNameError"
          @dismiss="teamModalOpen = false" @clear-name-error="teamNameError = ''" @save="saveTeam" />
        <IonToast :is-open="!!toast" :message="toast" :duration="3000" @didDismiss="toast = ''" />
      </IonPage>
    </IonSplitPane>
    <IonButton v-if="updateAvailable" class="app-update" :disabled="offline"
      :aria-description="t('ui.appUpdateAvailable')" @click="updateApp">
      {{ t('ui.appUpdate') }}
    </IonButton>
  </IonApp>
</template>

<style scoped>
.app-update {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  z-index: 10;
  min-height: 44px;
  margin: 0;
  --background: var(--sh-orange-ink);
  --border-radius: 999px;
  --box-shadow: 0 4px 16px rgba(35,38,55,.22);
}
.workspace.has-app-update { padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }
.team-profile-name { margin: 0; padding: .85rem 1rem; font-size: clamp(1.25rem, 3vw, 2rem); }
.team-detail-tabs {
  position: sticky;
  top: 0;
  z-index: 5;
  padding: .3rem .5rem .5rem;
  margin-bottom: .65rem;
  background: var(--sh-canvas);
  border-bottom: 1px solid var(--sh-line);
}
.team-detail-tabs ion-segment { max-width: 36rem; }
.team-tab-panel { min-height: 38svh; }
.team-detail-tabs ion-segment-button { min-width: max-content; --padding-start: .35rem; --padding-end: .35rem; }
</style>
