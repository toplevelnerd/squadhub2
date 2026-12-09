<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonSpinner,
  IonChip, IonLabel, IonIcon,
} from '@ionic/vue';
import { addOutline, arrowBackOutline, calendarOutline, checkmarkCircleOutline, trophyOutline } from 'ionicons/icons';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Team } from '../services/catalogApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Competition, type CompetitionEntry, type CompetitionOpponentEntry, type Season } from '../services/gamesApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  clubId: string;
  sportCode: string;
  sportTypeId: string;
  teams: Team[];
  competitionId: string;
}>();
const emit = defineEmits<{ 'select-competition': [id: string] }>();

const seasons = ref<Season[]>([]);
const editions = ref<Competition[]>([]);
const entries = ref<CompetitionEntry[]>([]);
const opponentEntries = ref<CompetitionOpponentEntry[]>([]);
const opponents = ref<OpponentClub[]>([]);
const selection = ref('');
const selectedEdition = ref('');
const selectedCompetition = computed(() => props.competitionId);
const competitionFormOpen = ref(false);
const loadingEntries = ref(false);
const saving = ref(false);
const error = ref('');
const loading = ref(false);
const newCompetition = reactive({ name: '', kind: 'league' as Competition['kind'] });
const editionDraft = reactive({ name: '' });
const entryTeamId = ref('');
const opponentTeamId = ref('');
const ownOptions = computed(() => props.teams.filter((team) =>
  !entries.value.some((entry) => entry.teamId === team.id)));
const opponentOptions = computed(() => opponents.value.filter((club) => club.active).flatMap((club) =>
  club.teams.filter((team) => team.active && !opponentEntries.value.some((entry) => entry.teamId === team.id))
    .map((team) => ({ id: team.id, label: club.name + ' · ' + team.name }))));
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
  editionDraft.name = '';
  reconcileEdition();
  void loadEntries();
}

function chooseCompetition(id: string) {
  if (selectedCompetition.value === id) return;
  error.value = '';
  emit('select-competition', id);
}
watch(selectedCompetition, () => {
  selectedEdition.value = '';
  editionDraft.name = '';
  reconcileEdition();
  void loadEntries();
});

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
    const [s, c, opponentsReply] = await Promise.all([
      gamesApi.listSeasons(sportCode),
      gamesApi.listCompetitions(),
      opponentsApi.list(props.clubId),
    ]);
    if (request !== catalogRequest) return;
    opponents.value = opponentsReply.items;
    seasons.value = s.items;
    editions.value = c.items.filter((item) => item.sportCode === sportCode);
    if (!activeSeason.value) selection.value = s.items[0]?.id ?? '';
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
  opponentEntries.value = [];
  entryTeamId.value = '';
  opponentTeamId.value = '';
  loadingEntries.value = Boolean(id);
  if (!id) return;
  try {
    const response = await gamesApi.listEntries(id, clubId);
    if (request === entriesRequest && props.clubId === clubId &&
        activeEdition.value?.competitionSeasonId === id) {
      entries.value = response.items;
      opponentEntries.value = response.opponentEntries;
    }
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
  opponentEntries.value = [];
  entryTeamId.value = '';
  opponentTeamId.value = '';
  selectedEdition.value = '';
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
function createCompetition() {
  if (!canManageGlobal.value || !newCompetition.name) return;
  void execute(async () => {
    const saved = await gamesApi.createCompetition(
      props.sportTypeId, newCompetition.name, newCompetition.kind);
    emit('select-competition', saved.id);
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
function setParticipant(kind: 'own' | 'opponent', teamId: string, selected: boolean) {
  const editionId = activeEdition.value?.competitionSeasonId;
  if (!canRegister.value || !editionId || !teamId || loadingEntries.value || saving.value) return;
  void execute(() => gamesApi.setParticipant(editionId, props.clubId, teamId, kind, selected));
}
</script>

<template>
  <div class="competition-stack" :aria-busy="loading">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" name="crescent" />

    <div v-if="activeCompetition" class="section-card-title">
      <IonButton fill="clear" :disabled="saving" @click="chooseCompetition('')">
        <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.competitions') }}
      </IonButton>
      <h2>{{ activeCompetition.name }}</h2>
    </div>

    <IonCard v-if="activeCompetition">
      <IonCardHeader><IonCardTitle>{{ t('ui.season') }}</IonCardTitle></IonCardHeader>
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
      </IonCardContent>
    </IonCard>

    <IonCard v-if="!activeCompetition">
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
          <IonItem v-for="competition in competitionOptions" :key="competition.id" button
             :disabled="saving" :detail="true"
            @click="chooseCompetition(competition.id)">
            <IonIcon :icon="trophyOutline" slot="start" aria-hidden="true" />
            <IonLabel><h3>{{ competition.name }}</h3><p>{{ t('ui.' + competition.kind) }}</p></IonLabel>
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

      </IonCardContent>
    </IonCard>

    <IonCard v-if="activeCompetition">
      <IonCardHeader><IonCardTitle>{{ t('ui.editions') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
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
      </IonCardContent>
    </IonCard>

    <IonCard v-if="activeEdition">
      <IonCardHeader><IonCardTitle>{{ t('ui.teamEntries') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <p class="compact-note">{{ activeCompetition?.name }} · {{ activeEdition.editionName || activeSeason?.label }}</p>
        <IonSpinner v-if="loadingEntries" name="crescent" />
        <IonList v-else-if="entries.length || opponentEntries.length" class="records-list">
          <IonItem v-for="entry in entries" :key="entry.teamId">
            <IonLabel>{{ entry.teamName }}</IonLabel><IonChip slot="end">{{ entry.ageGroupLabel }}</IonChip>
            <IonButton v-if="canRegister && entry.clubId === clubId" slot="end" fill="clear" :disabled="saving"
              @click="setParticipant('own', entry.teamId, false)">{{ t('ui.removeLeagueParticipant') }}</IonButton>
          </IonItem>
          <IonItem v-for="entry in opponentEntries" :key="'opponent:' + entry.teamId">
            <IonLabel>{{ entry.clubName }} · {{ entry.teamName }}</IonLabel>
            <IonChip slot="end">{{ t(entry.active ? 'ui.opponents' : 'ui.opponentInactive') }}</IonChip>
            <IonButton v-if="canRegister" slot="end" fill="clear" :disabled="saving"
              @click="setParticipant('opponent', entry.teamId, false)">{{ t('ui.removeLeagueParticipant') }}</IonButton>
          </IonItem>
        </IonList>
        <p v-else class="empty">{{ t('ui.noEntries') }}</p>
        <template v-if="canRegister && !loadingEntries">
          <IonItem v-if="ownOptions.length">
            <IonSelect :label="t('ui.registerOwnTeam')" label-placement="stacked"
              :value="entryTeamId"
              @ionChange="entryTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="team in ownOptions" :key="team.id" :value="team.id">
                {{ team.name }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonButton v-if="ownOptions.length" :disabled="saving || !entryTeamId"
            @click="setParticipant('own', entryTeamId, true)">{{ t('ui.registerTeam') }}</IonButton>
          <IonItem v-if="opponentOptions.length">
            <IonSelect :label="t('ui.registerLeagueOpponent')" label-placement="stacked"
               :value="opponentTeamId" @ionChange="opponentTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="team in opponentOptions" :key="team.id" :value="team.id">{{ team.label }}</IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonButton v-if="opponentOptions.length" :disabled="saving || !opponentTeamId"
            @click="setParticipant('opponent', opponentTeamId, true)">{{ t('ui.registerTeam') }}</IonButton>
        </template>
      </IonCardContent>
    </IonCard>
  </div>
</template>
