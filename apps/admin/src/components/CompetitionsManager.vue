<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonSpinner,
  IonChip, IonNote, IonLabel, IonIcon,
} from '@ionic/vue';
import { addOutline, calendarOutline, checkmarkCircleOutline, trophyOutline } from 'ionicons/icons';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Team } from '../services/catalogApi.js';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Competition, type CompetitionEntry, type Season } from '../services/gamesApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  clubId: string;
  sportCode: string;
  sportTypeId: string;
  teams: Team[];
}>();

const seasons = ref<Season[]>([]);
const editions = ref<Competition[]>([]);
const entries = ref<CompetitionEntry[]>([]);
const selection = ref('');
const selectedEdition = ref('');
const selectedCompetition = ref('');
const seasonFormOpen = ref(false);
const competitionFormOpen = ref(false);
const loadingEntries = ref(false);
const saving = ref(false);
const error = ref('');
const loading = ref(false);
const newSeason = reactive({ code: '', label: '', startsOn: '', endsOn: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
const newPhase = reactive({ code: 'regular' as 'pre' | 'regular' | 'post',
  startsOn: '', endsOn: '' });
const newCompetition = reactive({ name: '', kind: 'league' as Competition['kind'] });
const editionDraft = reactive({ name: '' });
const entryTeamId = ref('');
const canManageGlobal = computed(() => Boolean(authProfile.value?.systemAdmin));
const canRegister = computed(() =>
  canManageGlobal.value || authProfile.value?.clubRoles.some(
    (role) => role.clubId === props.clubId && role.role === 'manager'));
const competitionOptions = computed(() =>
  [...new Map(editions.value.map((edition) => [edition.id, edition])).values()]);
const activeSeason = computed(() => seasons.value.find((season) => season.id === selection.value));
const activeCompetition = computed(() =>
  competitionOptions.value.find((competition) => competition.id === selectedCompetition.value));
const seasonalEditions = computed(() => editions.value.filter((edition) =>
  edition.competitionSeasonId && edition.seasonId === selection.value &&
  edition.id === selectedCompetition.value));
const activeEdition = computed(() =>
  seasonalEditions.value.find((edition) => edition.competitionSeasonId === selectedEdition.value));

let catalogRequest = 0;
let entriesRequest = 0;

function reconcileEdition() {
  if (!activeEdition.value) selectedEdition.value = seasonalEditions.value[0]?.competitionSeasonId ?? '';
}

function chooseSeason(id: string) {
  if (selection.value === id) return;
  selection.value = id;
  selectedEdition.value = '';
  newPhase.startsOn = '';
  newPhase.endsOn = '';
  editionDraft.name = '';
  reconcileEdition();
  void loadEntries();
}

function chooseCompetition(id: string) {
  if (selectedCompetition.value === id) return;
  selectedCompetition.value = id;
  selectedEdition.value = '';
  editionDraft.name = '';
  reconcileEdition();
  void loadEntries();
}

function chooseEdition(id: string) {
  if (selectedEdition.value === id) return;
  selectedEdition.value = id;
  void loadEntries();
}

async function load() {
  const request = ++catalogRequest;
  const sportCode = props.sportCode;
  loading.value = true;
  error.value = '';
  try {
    const [s, c] = await Promise.all([
      gamesApi.listSeasons(sportCode),
      gamesApi.listCompetitions(),
    ]);
    if (request !== catalogRequest) return;
    seasons.value = s.items;
    editions.value = c.items.filter((item) => item.sportCode === sportCode);
    if (!activeSeason.value) selection.value = s.items[0]?.id ?? '';
    if (!activeCompetition.value) {
      selectedCompetition.value = editions.value.find(
        (edition) => edition.seasonId === selection.value)?.id ?? competitionOptions.value[0]?.id ?? '';
    }
    reconcileEdition();
    await loadEntries();
  } catch (cause) {
    if (request === catalogRequest) {
      error.value = cause instanceof Error ? cause.message : t('ui.competitionsLoadFailed');
    }
  } finally {
    if (request === catalogRequest) loading.value = false;
  }
}

async function loadEntries() {
  const request = ++entriesRequest;
  const id = activeEdition.value?.competitionSeasonId;
  const clubId = props.clubId;
  entries.value = [];
  entryTeamId.value = '';
  loadingEntries.value = Boolean(id);
  if (!id) return;
  try {
    const response = await gamesApi.listEntries(id, clubId);
    if (request === entriesRequest && props.clubId === clubId &&
        activeEdition.value?.competitionSeasonId === id) entries.value = response.items;
  } catch (cause) {
    if (request === entriesRequest && props.clubId === clubId) {
      error.value = cause instanceof Error ? cause.message : t('ui.competitionsLoadFailed');
    }
  } finally {
    if (request === entriesRequest) loadingEntries.value = false;
  }
}

watch(() => [props.clubId, props.sportCode, props.sportTypeId], () => {
  ++entriesRequest;
  entries.value = [];
  entryTeamId.value = '';
  selectedEdition.value = '';
  selectedCompetition.value = '';
  selection.value = '';
  void load();
});
onMounted(() => void load());

async function execute(action: () => Promise<unknown>) {
  saving.value = true;
  error.value = '';
  try {
    await action();
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.changeSaveFailed');
  } finally {
    saving.value = false;
  }
}
function createSeason() {
  if (!canManageGlobal.value || !newSeason.code || !newSeason.label ||
    !newSeason.startsOn || !newSeason.endsOn) return;
  void execute(async () => {
    const saved = await gamesApi.createSeason(props.sportTypeId,
      newSeason.code, newSeason.label, newSeason.startsOn, newSeason.endsOn, newSeason.timezone);
    selection.value = saved.id;
    selectedEdition.value = '';
    seasonFormOpen.value = false;
    newSeason.code = '';
    newSeason.label = '';
  });
}
function addPhase() {
  if (!canManageGlobal.value || !selection.value ||
    !newPhase.startsOn || !newPhase.endsOn) return;
  void execute(async () => {
    await gamesApi.addPhase(selection.value, newPhase.code, newPhase.startsOn, newPhase.endsOn);
    newPhase.startsOn = '';
    newPhase.endsOn = '';
  });
}
function createCompetition() {
  if (!canManageGlobal.value || !newCompetition.name) return;
  void execute(async () => {
    const saved = await gamesApi.createCompetition(
      props.sportTypeId, newCompetition.name, newCompetition.kind);
    selectedCompetition.value = saved.id;
    selectedEdition.value = '';
    competitionFormOpen.value = false;
    newCompetition.name = '';
  });
}
function createEdition() {
  if (!canManageGlobal.value || !activeCompetition.value || !activeSeason.value) return;
  void execute(async () => {
    const saved = await gamesApi.addEdition(
      selectedCompetition.value, selection.value, editionDraft.name.trim() || null);
    selectedEdition.value = saved.id;
    editionDraft.name = '';
  });
}
function registerTeam() {
  const editionId = activeEdition.value?.competitionSeasonId;
  const teamId = entryTeamId.value;
  if (!canRegister.value || !editionId || !teamId) return;
  void execute(() => gamesApi.registerTeam(editionId, teamId));
}
</script>

<template>
  <div class="competition-stack" :aria-busy="loading">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" name="crescent" />

    <IonCard>
      <IonCardHeader class="section-card-title">
        <IonCardTitle>{{ t('ui.seasons') }}</IonCardTitle>
        <IonButton v-if="canManageGlobal" size="small" fill="outline"
          :disabled="saving || !sportTypeId" :aria-expanded="seasonFormOpen"
          @click="seasonFormOpen = !seasonFormOpen">
          <IonIcon :icon="addOutline" slot="start" aria-hidden="true" /> {{ t('ui.seasonAdd') }}
        </IonButton>
      </IonCardHeader>
      <IonCardContent>
        <IonList v-if="seasons.length" class="records-list selection-list">
          <IonItem v-for="season in seasons" :key="season.id" button :detail="false"
            :disabled="saving" :aria-current="selection === season.id ? 'true' : undefined"
            @click="chooseSeason(season.id)">
            <IonIcon :icon="calendarOutline" slot="start" aria-hidden="true" />
            <IonLabel><h3>{{ season.label }}</h3><p>{{ season.startsOn }} – {{ season.endsOn }}</p></IonLabel>
            <IonIcon v-if="selection === season.id" :icon="checkmarkCircleOutline" slot="end" aria-hidden="true" />
          </IonItem>
        </IonList>
        <p v-else-if="!loading" class="empty">{{ t('ui.noSeasons') }}</p>

        <div v-if="canManageGlobal && seasonFormOpen" class="section-form">
          <IonList>
            <IonItem><IonInput :label="t('ui.seasonCode')" label-placement="stacked" :value="newSeason.code"
              placeholder="2026-27" @ionInput="newSeason.code = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.name')" label-placement="stacked" :value="newSeason.label"
              placeholder="2026/27" @ionInput="newSeason.label = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.startInclusive')" label-placement="stacked" type="date"
              :value="newSeason.startsOn" @ionInput="newSeason.startsOn = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.endExclusive')" label-placement="stacked" type="date"
              :value="newSeason.endsOn" @ionInput="newSeason.endsOn = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.timezone')" label-placement="stacked" :value="newSeason.timezone"
              @ionInput="newSeason.timezone = String($event.detail.value ?? '')" /></IonItem>
          </IonList>
          <IonButton :disabled="saving || !sportTypeId || !newSeason.code || !newSeason.label ||
            !newSeason.startsOn || !newSeason.endsOn" @click="createSeason">{{ t('ui.seasonSave') }}</IonButton>
        </div>

        <details v-if="canManageGlobal && activeSeason" :key="activeSeason.id" class="section-details">
          <summary>{{ t('ui.seasonPhase') }} · {{ activeSeason.label }}</summary>
          <div class="season-phase-form">
            <IonNote>{{ t('ui.phaseOverlap') }}</IonNote>
            <IonList>
              <IonItem><IonSelect :label="t('ui.phase')" label-placement="stacked" :value="newPhase.code"
                @ionChange="newPhase.code = $event.detail.value">
                <IonSelectOption value="pre">{{ t('ui.preseason') }}</IonSelectOption>
                <IonSelectOption value="regular">{{ t('ui.regularSeason') }}</IonSelectOption>
                <IonSelectOption value="post">{{ t('ui.postseason') }}</IonSelectOption>
              </IonSelect></IonItem>
              <IonItem><IonInput :label="t('ui.start')" type="date" :value="newPhase.startsOn"
                @ionInput="newPhase.startsOn = String($event.detail.value ?? '')" /></IonItem>
              <IonItem><IonInput :label="t('ui.endExclusive')" type="date" :value="newPhase.endsOn"
                @ionInput="newPhase.endsOn = String($event.detail.value ?? '')" /></IonItem>
            </IonList>
            <IonButton :disabled="saving || !newPhase.startsOn || !newPhase.endsOn"
              @click="addPhase">{{ t('ui.phaseSave') }}</IonButton>
          </div>
        </details>
      </IonCardContent>
    </IonCard>

    <IonCard>
      <IonCardHeader class="section-card-title">
        <IonCardTitle>{{ t('ui.competitions') }}</IonCardTitle>
        <IonButton v-if="canManageGlobal" size="small" fill="outline"
          :disabled="saving || !sportTypeId" :aria-expanded="competitionFormOpen"
          @click="competitionFormOpen = !competitionFormOpen">
          <IonIcon :icon="addOutline" slot="start" aria-hidden="true" /> {{ t('ui.competitionCreate') }}
        </IonButton>
      </IonCardHeader>
      <IonCardContent>
        <IonList v-if="competitionOptions.length" class="records-list selection-list">
          <IonItem v-for="competition in competitionOptions" :key="competition.id" button :detail="false"
            :disabled="saving" :aria-current="selectedCompetition === competition.id ? 'true' : undefined"
            @click="chooseCompetition(competition.id)">
            <IonIcon :icon="trophyOutline" slot="start" aria-hidden="true" />
            <IonLabel><h3>{{ competition.name }}</h3><p>{{ t('ui.' + competition.kind) }}</p></IonLabel>
            <IonIcon v-if="selectedCompetition === competition.id" :icon="checkmarkCircleOutline" slot="end" aria-hidden="true" />
          </IonItem>
        </IonList>
        <p v-else-if="!loading" class="empty">{{ t('ui.noCompetitions') }}</p>
        <div v-if="canManageGlobal && competitionFormOpen" class="section-form">
          <IonList>
            <IonItem><IonInput :label="t('ui.competitionName')" label-placement="stacked"
              :value="newCompetition.name"
              @ionInput="newCompetition.name = String($event.detail.value ?? '')" /></IonItem>
            <IonItem>
              <IonSelect :label="t('ui.type')" label-placement="stacked" :value="newCompetition.kind"
                @ionChange="newCompetition.kind = $event.detail.value">
                <IonSelectOption value="league">{{ t('ui.league') }}</IonSelectOption>
                <IonSelectOption value="cup">{{ t('ui.cup') }}</IonSelectOption>
                <IonSelectOption value="tournament">{{ t('ui.tournament') }}</IonSelectOption>
                <IonSelectOption value="friendly">{{ t('ui.friendly') }}</IonSelectOption>
              </IonSelect>
            </IonItem>
          </IonList>
          <IonButton :disabled="saving || !newCompetition.name" @click="createCompetition">
            {{ t('ui.competitionCreate') }}
          </IonButton>
        </div>

        <template v-if="activeCompetition">
          <h3 class="edition-heading">{{ t('ui.editions') }} · {{ activeCompetition.name }}</h3>
          <p v-if="activeSeason" class="compact-note">{{ t('ui.season') }}: {{ activeSeason.label }}</p>
          <p v-else class="compact-note">{{ t('ui.selectSeasonForEditions') }}</p>
          <IonList v-if="seasonalEditions.length" class="records-list selection-list">
            <IonItem v-for="edition in seasonalEditions" :key="edition.competitionSeasonId ?? edition.id"
              button :detail="false" :disabled="saving"
              :aria-current="selectedEdition === edition.competitionSeasonId ? 'true' : undefined"
              @click="chooseEdition(edition.competitionSeasonId ?? '')">
              <IonLabel><h3>{{ edition.editionName || activeSeason?.label }}</h3></IonLabel>
              <IonIcon v-if="selectedEdition === edition.competitionSeasonId"
                :icon="checkmarkCircleOutline" slot="end" aria-hidden="true" />
            </IonItem>
          </IonList>
          <p v-else-if="activeSeason && !loading" class="empty">{{ t('ui.noEditionsForSeason') }}</p>
          <details v-if="canManageGlobal && activeSeason" :key="activeCompetition.id + activeSeason.id"
            class="section-details">
            <summary>{{ t('ui.editionCreate') }}</summary>
            <IonList>
              <IonItem><IonInput :label="t('ui.editionOptional')" label-placement="stacked"
                :value="editionDraft.name"
                @ionInput="editionDraft.name = String($event.detail.value ?? '')" /></IonItem>
            </IonList>
            <IonButton :disabled="saving" @click="createEdition">{{ t('ui.editionCreate') }}</IonButton>
          </details>
        </template>
      </IonCardContent>
    </IonCard>

    <IonCard v-if="activeEdition">
      <IonCardHeader><IonCardTitle>{{ t('ui.teamEntries') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <p class="compact-note">{{ activeCompetition?.name }} · {{ activeEdition.editionName || activeSeason?.label }}</p>
        <IonSpinner v-if="loadingEntries" name="crescent" />
        <IonList v-else-if="entries.length" class="records-list">
          <IonItem v-for="entry in entries" :key="entry.teamId">
            <IonLabel>{{ entry.teamName }}</IonLabel><IonChip slot="end">{{ entry.ageGroupLabel }}</IonChip>
          </IonItem>
        </IonList>
        <p v-else class="empty">{{ t('ui.noEntries') }}</p>
        <template v-if="canRegister">
          <IonItem>
            <IonSelect :label="t('ui.registerOwnTeam')" label-placement="stacked"
              :value="entryTeamId"
              @ionChange="entryTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">
                {{ team.name }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonButton :disabled="saving || !entryTeamId" @click="registerTeam">
            {{ t('ui.registerTeam') }}
          </IonButton>
        </template>
      </IonCardContent>
    </IonCard>
  </div>
</template>
