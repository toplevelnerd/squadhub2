<script setup lang="ts">
import {
  IonApp, IonPage, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton,
  IonMenu, IonMenuToggle, IonContent, IonList, IonItem, IonLabel, IonIcon, IonButton,
  IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonSpinner,
  IonBadge, IonChip, IonSearchbar, IonToast,
} from '@ionic/vue';
import {
  peopleOutline, shieldOutline, calendarOutline, trophyOutline, settingsOutline,
  businessOutline, chevronForwardOutline, refreshOutline, pencilOutline,
  cloudOfflineOutline, addOutline,
} from 'ionicons/icons';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import ClubEditor from './components/ClubEditor.vue';
import TeamEditor from './components/TeamEditor.vue';
import { catalogApi, type Club, type Team, type ClubDraft, type TeamDraft, type SportType, type AgeGroup } from './services/catalogApi.js';
import {
  authProfile, authError, authLoading, signIn, signOut, initializeAuth,
  isAuthConfigured, canManageClub, canEditTeam,
} from './services/auth.js';

type Section = 'clubs' | 'teams' | 'players' | 'competitions' | 'games' | 'settings';
const section = ref<Section>('clubs');
const clubs = ref<Club[]>([]);
const teams = ref<Team[]>([]);
const sports = ref<SportType[]>([]);
const ageGroups = ref<AgeGroup[]>([]);
const activeClubId = ref<string | null>(null);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const offline = ref(!navigator.onLine);
const search = ref('');
const clubModalOpen = ref(false);
const editedClub = ref<Club | null>(null);
const teamModalOpen = ref(false);
const editedTeam = ref<string | null>(null);
const teamInitial = ref<TeamDraft | null>(null);
const toast = ref('');

const menuEntries: { section: Section; label: string; icon: string }[] = [
  { section: 'clubs', label: 'Clubs', icon: businessOutline },
  { section: 'teams', label: 'Teams', icon: peopleOutline },
  { section: 'players', label: 'Spieler & Kader', icon: shieldOutline },
  { section: 'competitions', label: 'Wettbewerbe', icon: trophyOutline },
  { section: 'games', label: 'Spiele', icon: calendarOutline },
  { section: 'settings', label: 'Einstellungen', icon: settingsOutline },
];
const sectionTitle = computed(() => menuEntries.find((entry) => entry.section === section.value)?.label ?? 'SquadHub');
const activeClub = computed(() => clubs.value.find((club) => club.id === activeClubId.value) ?? null);
const filteredClubs = computed(() => clubs.value.filter((club) =>
  `${club.name} ${club.shortName ?? ''}`.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()),
));
const filteredTeams = computed(() => teams.value.filter((team) =>
  `${team.name} ${team.shortName}`.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()),
));
const canCreateTeam = computed(() => Boolean(activeClubId.value && canManageClub(activeClubId.value)));
const canEditCurrentTeam = computed(() => Boolean(activeClubId.value && canEditTeam(activeClubId.value)));

async function loadClubs() {
  busy.value = true;
  error.value = '';
  try {
    clubs.value = (await catalogApi.listClubs()).items;
    if (activeClubId.value && !clubs.value.some((club) => club.id === activeClubId.value)) {
      activeClubId.value = null;
      teams.value = [];
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Clubs konnten nicht geladen werden.';
  } finally {
    busy.value = false;
  }
}

async function loadSports() {
  try {
    sports.value = (await catalogApi.listSports()).items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Sportarten konnten nicht geladen werden.';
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
      sport ? catalogApi.listAgeGroups(sport.id) : Promise.resolve({ items: [] }),
    ]);
    teams.value = newTeams.items;
    ageGroups.value = newGroups.items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Teamdaten konnten nicht geladen werden.';
  } finally {
    busy.value = false;
  }
}

function navigate(next: Section) {
  section.value = next;
  search.value = '';
}

function showClubEditor(club: Club | null) {
  if (club && !canManageClub(club.id)) return;
  if (!club && !authProfile.value?.systemAdmin) return;
  editedClub.value = club;
  clubModalOpen.value = true;
}

async function saveClub({ sportTypeId, draft }: { sportTypeId: string; draft: ClubDraft }) {
  saving.value = true;
  try {
    const result = editedClub.value
      ? await catalogApi.saveClub(editedClub.value.id, draft)
      : await catalogApi.createClub(sportTypeId, draft);
    clubModalOpen.value = false;
    toast.value = 'Club gespeichert.';
    await loadClubs();
    if (result.id === activeClubId.value) await selectClub(result.id);
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : 'Club konnte nicht gespeichert werden.';
  } finally {
    saving.value = false;
  }
}

async function showTeamEditor(team: Team | null) {
  const clubId = activeClubId.value;
  if (!clubId) return;
  if (team && !canEditTeam(clubId)) return;
  if (!team && !canManageClub(clubId)) return;
  if (!ageGroups.value.length) {
    toast.value = 'Zuerst müssen Altersklassen für die Sportart hinterlegt werden.';
    return;
  }
  editedTeam.value = team?.id ?? null;
  try {
    teamInitial.value = team ? await catalogApi.getTeamEditor(team.id) : null;
    teamModalOpen.value = true;
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : 'Teamdaten konnten nicht geladen werden.';
  }
}

async function saveTeam(draft: TeamDraft) {
  const clubId = activeClubId.value;
  if (!clubId) return;
  saving.value = true;
  try {
    if (editedTeam.value) {
      await catalogApi.saveTeam(editedTeam.value, draft);
    } else {
      await catalogApi.createTeam(clubId, draft);
    }
    teamModalOpen.value = false;
    toast.value = 'Team gespeichert.';
    await selectClub(clubId);
  } catch (cause) {
    toast.value = cause instanceof Error ? cause.message : 'Team konnte nicht gespeichert werden.';
  } finally {
    saving.value = false;
  }
}

function setOnlineStatus() { offline.value = !navigator.onLine; }

onMounted(() => {
  window.addEventListener('online', setOnlineStatus);
  window.addEventListener('offline', setOnlineStatus);
  initializeAuth();
  void Promise.all([loadSports(), loadClubs()]);
});
onUnmounted(() => {
  window.removeEventListener('online', setOnlineStatus);
  window.removeEventListener('offline', setOnlineStatus);
});
</script>

<template>
  <IonApp>
    <IonMenu content-id="squadhub-main" side="start" type="overlay">
      <IonHeader><IonToolbar class="menu-title"><IonTitle>SquadHub</IonTitle></IonToolbar></IonHeader>
      <IonContent>
        <IonList lines="none">
          <IonMenuToggle v-for="entry in menuEntries" :key="entry.section">
            <IonItem button :detail="false" :class="{ 'selected-menu-item': section === entry.section }"
              @click="navigate(entry.section)">
              <IonIcon :icon="entry.icon" slot="start" />
              <IonLabel>{{ entry.label }}</IonLabel>
            </IonItem>
          </IonMenuToggle>
        </IonList>
        <div class="menu-foot">SquadHub2 · Ionic Datenpflege-App / PWA</div>
      </IonContent>
    </IonMenu>

    <IonPage id="squadhub-main">
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start"><IonMenuButton /></IonButtons>
          <IonTitle>{{ sectionTitle }}</IonTitle>
          <IonButtons slot="end">
            <IonButton v-if="authProfile" @click="signOut">Abmelden</IonButton>
            <IonButton v-else :disabled="!isAuthConfigured() || authLoading" @click="signIn">
              Anmelden
            </IonButton>
            <IonButton aria-label="Daten neu laden" @click="loadClubs">
              <IonIcon slot="icon-only" :icon="refreshOutline" />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent class="ion-padding">
        <div class="workspace">
          <div class="page-heading">
            <div>
              <div class="eyebrow">SquadHub / Administration</div>
              <h1>{{ sectionTitle }}</h1>
              <p v-if="section === 'clubs'">Vereine als zentrale Datenquelle für Mannschaften und deren Darstellung.</p>
              <p v-else-if="section === 'teams'">Mannschaften erben Clubdaten und können sie individuell überschreiben.</p>
              <p v-else>Die Datenhaltung und Berechtigungen bleiben im SquadHub2-Backend.</p>
            </div>
            <IonBadge :color="authProfile ? 'success' : 'medium'">
              {{ authProfile ? 'ANGEMELDET' : 'ÖFFENTLICHE ANSICHT' }}
            </IonBadge>
          </div>

          <div v-if="offline" class="notice" role="status">
            <IonIcon :icon="cloudOfflineOutline" /> Offline – Datenänderungen sind nicht verfügbar.
          </div>
          <div v-if="authError" class="notice danger" role="alert">{{ authError }}</div>
          <div v-if="!isAuthConfigured()" class="notice" role="status">
            Die Anmeldung ist noch nicht eingerichtet. Die öffentliche Übersicht bleibt verfügbar.
          </div>
          <div v-if="error" class="notice danger" role="alert">{{ error }}</div>
          <div v-if="busy" class="busy"><IonSpinner name="crescent" /> Daten werden geladen …</div>

          <template v-if="section === 'clubs'">
            <div class="section-controls">
              <IonSearchbar v-model="search" placeholder="Clubs suchen" :debounce="250" />
              <IonButton v-if="authProfile?.systemAdmin" @click="showClubEditor(null)">
                <IonIcon :icon="addOutline" slot="start" /> Club
              </IonButton>
            </div>
            <div v-if="!busy && !filteredClubs.length" class="empty">
              Keine Clubs vorhanden. Ein Systemadministrator kann Clubs anlegen.
            </div>
            <div class="cards-grid">
              <IonCard v-for="club in filteredClubs" :key="club.id" class="record-card">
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
                    <IonButton fill="outline" size="small" @click="selectClub(club.id); navigate('teams')">
                      Teams <IonIcon :icon="chevronForwardOutline" slot="end" />
                    </IonButton>
                    <IonButton v-if="canManageClub(club.id)" fill="clear" size="small"
                      @click="showClubEditor(club)">
                      <IonIcon :icon="pencilOutline" slot="start" /> Bearbeiten
                    </IonButton>
                  </div>
                </IonCardContent>
              </IonCard>
            </div>
          </template>

          <template v-else-if="section === 'teams'">
            <div class="team-toolbar">
              <label for="club-choice">Club</label>
              <select id="club-choice" :value="activeClubId ?? ''"
                @change="selectClub(($event.target as HTMLSelectElement).value)">
                <option value="" disabled>Club wählen</option>
                <option v-for="club in clubs" :key="club.id" :value="club.id">{{ club.name }}</option>
              </select>
              <IonButton v-if="canCreateTeam" @click="showTeamEditor(null)">
                <IonIcon :icon="addOutline" slot="start" /> Team
              </IonButton>
            </div>
            <IonSearchbar v-model="search" placeholder="Teams suchen" :debounce="250" />
            <div v-if="!activeClubId" class="empty">Wähle einen Club aus, um seine Teams anzuzeigen.</div>
            <div v-else-if="!busy && !filteredTeams.length" class="empty">Keine aktiven Teams vorhanden.</div>
            <IonList v-else class="records-list">
              <IonItem v-for="team in filteredTeams" :key="team.id" :detail="false">
                <div class="club-mark small" slot="start" :style="{ backgroundColor: team.primaryColor ?? '#283a52' }">
                  <img v-if="team.logoUrl" :src="team.logoUrl" alt="" />
                  <span v-else>{{ team.variantCode || 'T' }}</span>
                </div>
                <IonLabel>
                  <h2>{{ team.name }}</h2>
                  <p>{{ team.shortName }} · Altersklasse {{ team.ageGroupLabel }}</p>
                </IonLabel>
                <IonButton v-if="canEditCurrentTeam" fill="clear" size="small"
                  slot="end" @click="showTeamEditor(team)">
                  <IonIcon :icon="pencilOutline" slot="icon-only" />
                </IonButton>
                <IonBadge v-else color="light" slot="end">{{ team.variantCode || '—' }}</IonBadge>
              </IonItem>
            </IonList>
          </template>

          <template v-else>
            <IonCard>
              <IonCardHeader><IonCardTitle>{{ sectionTitle }}</IonCardTitle></IonCardHeader>
              <IonCardContent>
                Dieses Modul wird nach Umsetzung des relationalen Modells und der objektbezogenen Berechtigungen angebunden.
              </IonCardContent>
            </IonCard>
          </template>
        </div>
      </IonContent>

      <ClubEditor :is-open="clubModalOpen" :club="editedClub" :sports="sports"
        :saving="saving" @dismiss="clubModalOpen = false" @save="saveClub" />
      <TeamEditor :is-open="teamModalOpen" :is-new="!editedTeam" :initial="teamInitial"
        :age-groups="ageGroups" :saving="saving" @dismiss="teamModalOpen = false" @save="saveTeam" />
      <IonToast :is-open="!!toast" :message="toast" :duration="3000" @didDismiss="toast = ''" />
    </IonPage>
  </IonApp>
</template>
