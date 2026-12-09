<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonSpinner,
  IonChip, IonLabel, IonIcon,
} from '@ionic/vue';
import { addOutline, arrowBackOutline, trophyOutline } from 'ionicons/icons';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Team } from '../services/catalogApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Competition, type CompetitionEntry, type CompetitionOpponentEntry, type Game, type Season } from '../services/gamesApi.js';

import { pickCompetitionSeason } from '../services/competitionSeason.js';

const { t, d } = useI18n({ useScope: 'global' });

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
const games = ref<Game[]>([]);
const gamesNext = ref<number | null>(null);
const gamesLoading = ref(false);
const gamesError = ref('');
const seasonSetupOpen = ref(false);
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
let gamesRequest = 0;

function reconcileEdition() {
  if (!activeEdition.value) selectedEdition.value = seasonalEditions.value[0]?.competitionSeasonId ?? '';
}

function chooseSeason(id: string) {
  if (selection.value === id) return;
  selection.value = id;
  selectedEdition.value = '';
  editionDraft.name = '';
  seasonSetupOpen.value = false;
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
  seasonSetupOpen.value = false;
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
    if (!activeSeason.value) selection.value = pickCompetitionSeason(s.items);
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

async function loadGames(offset = 0) {
  const request = ++gamesRequest;
  const clubId = props.clubId;
  const seasonId = activeSeason.value?.id;
  const competitionSeasonId = activeEdition.value?.competitionSeasonId;
  const competitionId = activeCompetition.value?.id;
  gamesError.value = '';
  if (offset === 0) {
    games.value = [];
    gamesNext.value = null;
  }
  gamesLoading.value = Boolean(seasonId && competitionSeasonId && competitionId);
  if (!seasonId || !competitionSeasonId || !competitionId) return;
  try {
    const response = await gamesApi.listClubGames(clubId, seasonId, {
      competitionId, competitionSeasonId, offset,
    });
    if (request === gamesRequest) {
      games.value = offset ? [...games.value, ...response.items] : response.items;
      gamesNext.value = response.page.nextOffset;
    }
  } catch (cause) {
    if (request === gamesRequest) {
      gamesError.value = cause instanceof Error ? cause.message : t('ui.competitionsLoadFailed');
    }
  } finally {
    if (request === gamesRequest) gamesLoading.value = false;
  }
}

watch(() => [props.clubId, activeEdition.value?.competitionSeasonId], () => void loadGames());

watch(() => [props.clubId, props.sportCode, props.sportTypeId], () => {
  ++entriesRequest;
  entries.value = [];
  opponentEntries.value = [];
  entryTeamId.value = '';
  opponentTeamId.value = '';
  selectedEdition.value = '';
  selection.value = '';
  seasonSetupOpen.value = false;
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
    seasonSetupOpen.value = false;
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
        <IonItem v-if="seasons.length">
          <IonSelect :aria-label="t('ui.season')" :value="selection" :disabled="saving"
            @ionChange="chooseSeason(String($event.detail.value ?? ''))">
            <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
              {{ season.label }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="seasonalEditions.length > 1">
          <IonSelect :label="t('ui.competitionVariant')" :value="selectedEdition" :disabled="saving"
            @ionChange="chooseEdition(String($event.detail.value ?? ''))">
            <IonSelectOption v-for="edition in seasonalEditions" :key="edition.competitionSeasonId ?? edition.id"
              :value="edition.competitionSeasonId">
              {{ edition.editionName || activeCompetition.name }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <p v-if="!seasons.length && !loading" class="empty">{{ t('ui.noSeasons') }}</p>
        <p v-else-if="activeSeason && !activeEdition && !loading" class="empty">
          {{ t('ui.competitionSeasonNotSetup', { season: activeSeason.label }) }}
        </p>
        <template v-if="canManageGlobal && activeSeason && !loading">
          <IonButton size="small" fill="outline" :disabled="saving" :aria-expanded="seasonSetupOpen"
            @click="seasonSetupOpen = !seasonSetupOpen">
            {{ t(activeEdition ? 'ui.competitionVariantCreate' : 'ui.competitionSeasonSetup') }}
          </IonButton>
          <div v-if="seasonSetupOpen" class="section-form">
            <IonItem><IonInput :label="t('ui.competitionVariantOptional')" label-placement="stacked"
              :value="editionDraft.name" @ionInput="editionDraft.name = String($event.detail.value ?? '')" /></IonItem>
            <IonButton :disabled="saving || (Boolean(activeEdition) && !editionDraft.name.trim())"
              @click="createEdition">{{ t('ui.save') }}</IonButton>
          </div>
        </template>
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

    <IonCard v-if="activeEdition">
      <IonCardHeader><IonCardTitle>{{ t('ui.teamEntries') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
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
    <IonCard v-if="activeEdition">
      <IonCardHeader><IonCardTitle>{{ t('ui.games') }}</IonCardTitle></IonCardHeader>
      <IonCardContent :aria-busy="gamesLoading">
        <p v-if="gamesError" class="notice danger" role="alert">{{ gamesError }}</p>
        <IonList v-if="games.length" class="records-list">
          <IonItem v-for="game in games" :key="game.id">
            <IonLabel>
              <h3>{{ game.homeTeam.name }} · {{ game.awayTeam.name }}</h3>
              <p>{{ d(new Date(game.startsAt), 'short') }} · {{ t(game.status === 'in_progress' ? 'ui.inProgress' : 'ui.' + game.status) }}</p>
            </IonLabel>
            <strong v-if="game.homeScore !== null && game.awayScore !== null" slot="end">
              {{ game.homeScore }} : {{ game.awayScore }}
            </strong>
          </IonItem>
        </IonList>
        <p v-else-if="!gamesLoading && !gamesError" class="empty">{{ t('ui.noCompetitionGames') }}</p>
        <IonSpinner v-if="gamesLoading" name="crescent" />
        <IonButton v-else-if="gamesNext !== null || gamesError" fill="outline" size="small"
          @click="loadGames(gamesNext ?? 0)">{{ t(gamesError ? 'ui.competitionGamesRetry' : 'ui.competitionMoreGames') }}</IonButton>
      </IonCardContent>
    </IonCard>
  </div>
</template>
