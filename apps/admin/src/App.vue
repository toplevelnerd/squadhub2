<script setup lang="ts">
import {
  IonApp, IonPage, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton,
  IonMenu, IonContent, IonList, IonItem, IonLabel, IonIcon, IonButton,
  IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonSpinner,
  IonBadge, IonChip, IonNote, IonSearchbar, IonModal, IonInput,
  IonFooter, IonToast,
} from '@ionic/vue';
import {
  peopleOutline, shieldOutline, calendarOutline, trophyOutline, settingsOutline,
  businessOutline, chevronForwardOutline, refreshOutline, pencilOutline,
  cloudOfflineOutline,
} from 'ionicons/icons';
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { catalogApi, type Club, type Team, type ClubDraft } from './services/catalogApi.js';

type Section = 'clubs' | 'teams' | 'players' | 'competitions' | 'games' | 'settings';
const section = ref<Section>('clubs');
const clubs = ref<Club[]>([]);
const teams = ref<Team[]>([]);
const activeClubId = ref<string | null>(null);
const busy = ref(false);
const error = ref('');
const offline = ref(!navigator.onLine);
const search = ref('');
const showDraft = ref(false);
const toast = ref('');
const clubDraft = reactive<ClubDraft>({
  name: '', shortName: '', logoUrl: '', primaryColor: '', secondaryColor: '',
});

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
    error.value = cause instanceof Error ? cause.message : 'Clubs konnten nicht geladen werden';
  } finally {
    busy.value = false;
  }
}

async function selectClub(id: string) {
  activeClubId.value = id;
  busy.value = true;
  error.value = '';
  try {
    teams.value = (await catalogApi.listTeams(id)).items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Teams konnten nicht geladen werden';
  } finally {
    busy.value = false;
  }
}

function navigate(next: Section) {
  section.value = next;
  search.value = '';
}
function editClub(club: Club) {
  activeClubId.value = club.id;
  Object.assign(clubDraft, {
    name: club.name,
    shortName: club.shortName ?? '',
    logoUrl: club.logoUrl ?? '',
    primaryColor: club.primaryColor ?? '',
    secondaryColor: club.secondaryColor ?? '',
  });
  showDraft.value = true;
}
function explainWriteUnavailable() {
  toast.value = 'Bearbeitung wird nach Einrichtung von Anmeldung und Clubrechten freigeschaltet.';
}
function setOnlineStatus() { offline.value = !navigator.onLine; }

onMounted(() => {
  window.addEventListener('online', setOnlineStatus);
  window.addEventListener('offline', setOnlineStatus);
  void loadClubs();
});
onUnmounted(() => {
  window.removeEventListener('online', setOnlineStatus);
  window.removeEventListener('offline', setOnlineStatus);
});
</script>

<template>
  <IonApp>
    <IonMenu content-id="squadhub-main" side="start" type="overlay">
      <IonHeader>
        <IonToolbar class="menu-title">
          <IonTitle>SquadHub</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <IonList lines="none">
          <IonItem
            v-for="entry in menuEntries"
            :key="entry.section"
            button
            :detail="false"
            :class="{ 'selected-menu-item': section === entry.section }"
            @click="navigate(entry.section)"
          >
            <IonIcon :icon="entry.icon" slot="start" />
            <IonLabel>{{ entry.label }}</IonLabel>
          </IonItem>
        </IonList>
        <div class="menu-foot">SquadHub2 · Datenpflege-App / PWA</div>
      </IonContent>
    </IonMenu>

    <IonPage id="squadhub-main">
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start"><IonMenuButton /></IonButtons>
          <IonTitle>{{ sectionTitle }}</IonTitle>
          <IonButtons slot="end">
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
              <p v-else>Die Datenhaltung und Bearbeitungsrechte bleiben im SquadHub2-Backend.</p>
            </div>
            <IonBadge color="medium">READ ONLY · FOUNDATION</IonBadge>
          </div>

          <div v-if="offline" class="notice" role="status">
            <IonIcon :icon="cloudOfflineOutline" /> Offline – nur die App-Oberfläche ist verfügbar.
          </div>
          <div v-if="error" class="notice danger" role="alert">{{ error }}</div>
          <div v-if="busy" class="busy"><IonSpinner name="crescent" /> Daten werden geladen …</div>

          <template v-if="section === 'clubs'">
            <IonSearchbar v-model="search" placeholder="Clubs suchen" :debounce="250" />
            <div v-if="!busy && !filteredClubs.length" class="empty">
              Keine Clubs vorhanden. Die initiale Datenpflege wird mit dem geschützten Schreib-API freigeschaltet.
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
                    <IonButton fill="clear" size="small" @click="editClub(club)">
                      <IonIcon :icon="pencilOutline" slot="start" /> Details
                    </IonButton>
                  </div>
                </IonCardContent>
              </IonCard>
            </div>
          </template>

          <template v-else-if="section === 'teams'">
            <div class="team-toolbar">
              <label for="club-choice">Club</label>
              <select id="club-choice" :value="activeClubId ?? ''" @change="selectClub(($event.target as HTMLSelectElement).value)">
                <option value="" disabled>Club wählen</option>
                <option v-for="club in clubs" :key="club.id" :value="club.id">{{ club.name }}</option>
              </select>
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
                <IonBadge color="light" slot="end">{{ team.variantCode || '—' }}</IonBadge>
              </IonItem>
            </IonList>
          </template>

          <template v-else>
            <IonCard>
              <IonCardHeader><IonCardTitle>{{ sectionTitle }}</IonCardTitle></IonCardHeader>
              <IonCardContent>
                Das Modul wird nach dem relationalen Datenmodell und der objektbezogenen Autorisierung angebunden.
              </IonCardContent>
            </IonCard>
          </template>
        </div>
      </IonContent>

      <IonModal :is-open="showDraft" @didDismiss="showDraft = false">
        <IonHeader>
          <IonToolbar>
            <IonTitle>Club-Details</IonTitle>
            <IonButtons slot="end"><IonButton @click="showDraft = false">Schließen</IonButton></IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent class="ion-padding">
          <p class="modal-hint">Entwurfsvorschau. Speichern bleibt gesperrt, bis der OIDC-Login und die Clubberechtigungen implementiert sind.</p>
          <IonList>
            <IonItem><IonInput label="Clubname" label-placement="stacked" :value="clubDraft.name" @ionInput="clubDraft.name = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput label="Kurzname" label-placement="stacked" :value="clubDraft.shortName" @ionInput="clubDraft.shortName = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput label="Logo-URL" label-placement="stacked" :value="clubDraft.logoUrl" @ionInput="clubDraft.logoUrl = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput label="Primärfarbe" label-placement="stacked" :value="clubDraft.primaryColor" @ionInput="clubDraft.primaryColor = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput label="Sekundärfarbe" label-placement="stacked" :value="clubDraft.secondaryColor" @ionInput="clubDraft.secondaryColor = String($event.detail.value ?? '')" /></IonItem>
          </IonList>
          <IonButton expand="block" class="ion-margin-top" @click="explainWriteUnavailable">
            Speichern (noch nicht freigeschaltet)
          </IonButton>
          <IonNote>Weder lokale Entwürfe noch geschützte Vereinsdaten werden offline gespeichert.</IonNote>
        </IonContent>
      </IonModal>
      <IonToast :is-open="!!toast" :message="toast" :duration="3000" @didDismiss="toast = ''" />
    </IonPage>
  </IonApp>
</template>
