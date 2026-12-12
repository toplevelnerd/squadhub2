<script setup lang="ts">
import GameStatsPanel from './GameStatsPanel.vue';
import GamePeriodTable from './GamePeriodTable.vue';
import GameMatchup from './GameMatchup.vue';
import DetailHeader from './DetailHeader.vue';
import type { GameSection } from '../services/workspaceHistory.js';
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonCardHeader,
  IonContent, IonModal, IonHeader,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonToggle,
  IonTextarea, IonNote, IonSpinner, IonSegment, IonSegmentButton, IonLabel,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { gamesApi, type Game, type Competition, type CompetitionEntry, type CompetitionOpponentEntry,
  type GameDraft, type GameStatus, type Period, type Season } from '../services/gamesApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';
import { authProfile } from '../services/auth.js';
import type { CompetitionPhase } from '../services/statisticsScope.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{ clubId: string; sportCode: string; teamId?: string;
  gameId: string | null; openedGameSection: GameSection }>();
const emit = defineEmits<{ 'select-game': [id: string | null, section?: GameSection] }>();
const seasons = ref<Season[]>([]);
const editions = ref<Competition[]>([]);
const entries = ref<CompetitionEntry[]>([]);
const opponentEntries = ref<CompetitionOpponentEntry[]>([]);
const entriesReady = ref(false);
const gamePhases = ref<CompetitionPhase[]>([]);
const phaseLoadFailed = ref(false);
let entryRequest = 0;
const games = ref<Game[]>([]);
const opponents = ref<OpponentClub[]>([]);
const selectedSeason = ref('');
const editing = ref<string | null>(null);
const editorOpen = ref(false);
const editingFields = ref(false);
const statsGame = ref<Game | null>(null);
const gameSection = ref<GameSection>('details');
const visitedStats = ref(false);
let editorRequest = 0;
const editorLoading = ref(false);
function closeGame(clearHistory = true) {
  ++editorRequest;
  editorLoading.value = false;
  const notify = clearHistory && editorOpen.value && props.gameId;
  editorOpen.value = false;
  editingFields.value = false;
  if (notify) emit('select-game', null);
}
const editableStatTeams = computed(() => statsGame.value ? statTeams(statsGame.value) : []);
function selectGameSection(value: unknown) {
  if (value === 'details' || value === 'result' || (value === 'statistics' && editableStatTeams.value.length)) {
    gameSection.value = value;
    if (value === 'statistics') visitedStats.value = true;
  }
}
function statTeams(game: Game): { id: string; name: string }[] {
  return [game.homeTeam, game.awayTeam]
    .flatMap((clubTeam) => clubTeam.id && clubTeam.clubId === props.clubId
      ? [{ id: clubTeam.id, name: clubTeam.name }] : []);
}
const saving = ref(false);
const loading = ref(false);
const error = ref('');
const localDate = ref('');
const draft = reactive<GameDraft>({
  competitionSeasonId: '', phaseId: null, homeTeamId: null, awayTeamId: null,
  startsAt: '', venue: null, status: 'scheduled', homeScore: null,
  awayScore: null, wentOvertime: false, notes: null, published: false, periods: [],
});
const myClubRole = computed(() =>
  authProfile.value?.clubRoles.find((role) => role.clubId === props.clubId)?.role);
const canCreate = computed(() => authProfile.value?.systemAdmin || myClubRole.value === 'manager');
const canEdit = computed(() => canCreate.value || myClubRole.value === 'editor');
const opponentOptions = computed(() => {
  const selectable = new Map(opponentEntries.value.filter((team) => team.active).map((team) =>
    [team.teamId, team.clubName + ' · ' + team.teamName]));
  for (const club of opponents.value) for (const team of club.teams) {
    if (team.id === draft.homeOpponentTeamId || team.id === draft.awayOpponentTeamId) {
      selectable.set(team.id, club.name + ' · ' + team.name);
    }
  }
  return [...selectable].map(([id, label]) => ({ id: 'opponent:' + id, label }));
});
const homeSelection = computed(() => draft.homeOpponentTeamId ? 'opponent:' + draft.homeOpponentTeamId : draft.homeTeamId);
const awaySelection = computed(() => draft.awayOpponentTeamId ? 'opponent:' + draft.awayOpponentTeamId : draft.awayTeamId);
const validParticipants = computed(() => Boolean(homeSelection.value && awaySelection.value
  && homeSelection.value !== awaySelection.value && (draft.homeTeamId || draft.awayTeamId)
  && !(draft.homeOpponentTeamId && draft.awayOpponentTeamId)
  && entriesReady.value
  && entries.value.some((entry) => entry.teamId === (draft.homeTeamId ?? draft.awayTeamId) &&
    entry.clubId === props.clubId)));
function chooseParticipant(side: 'home' | 'away', value: unknown) {
  const id = String(value ?? '');
  const opponent = id.startsWith('opponent:') ? id.slice('opponent:'.length) : undefined;
  if (side === 'home') {
    draft.homeTeamId = opponent ? null : id || null;
    draft.homeOpponentTeamId = opponent;
  } else {
    draft.awayTeamId = opponent ? null : id || null;
    draft.awayOpponentTeamId = opponent;
  }
}
async function loadOpponents() {
  const context = props.clubId;
  try {
    const reply = await opponentsApi.list(context);
    if (props.clubId === context) opponents.value = reply.items;
  } catch (cause) {
    if (props.clubId === context) error.value = cause instanceof Error ? cause.message : t('ui.opponentsLoadFailed');
  }
}
const gameEditions = computed(() => editions.value.filter((edition) =>
  edition.competitionSeasonId && (!selectedSeason.value || edition.seasonId === selectedSeason.value),
));
const format = computed(() => draft.resultFormat ?? editions.value.find((edition) =>
  edition.competitionSeasonId === draft.competitionSeasonId)?.resultFormat);
type PeriodInput = { homeScore: number | null; awayScore: number | null };
const scores = ref<PeriodInput[]>([]);
const minimumPeriods = computed(() => {
  const rule = format.value;
  if (!rule) return 0;
  return rule.mode === 'sum' ? rule.regularCount : draft.status === 'completed' ? rule.setsToWin : 1;
});
const rowCount = computed(() => Math.max(minimumPeriods.value, scores.value.length));
const breakdownStarted = computed(() => scores.value.some((row) => row.homeScore !== null || row.awayScore !== null));
const periods = computed<Period[] | null>(() => {
  if (!breakdownStarted.value) return [];
  const rows: Period[] = [];
  for (const [index, row] of scores.value.entries()) {
    if (row.homeScore === null && row.awayScore === null) continue;
    if (index !== rows.length || row.homeScore === null || row.awayScore === null ||
        ![row.homeScore, row.awayScore].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
    rows.push({ number: index + 1, kind: periodKind(index + 1), homeScore: row.homeScore, awayScore: row.awayScore });
  }
  if (draft.status === 'completed' && rows.length < minimumPeriods.value) return null;
  return rows;
});
function periodKind(number: number): Period['kind'] {
  const rule = format.value;
  if (rule?.mode === 'sets_won') return 'set';
  return rule && number > rule.regularCount ? 'overtime' : 'regular';
}
const periodRows = computed(() => Array.from({ length: rowCount.value }, (_, index) => ({
  number: index + 1, homeScore: scores.value[index]?.homeScore ?? null, awayScore: scores.value[index]?.awayScore ?? null,
})));
function participantName(side: 'home' | 'away') {
  const id = side === 'home' ? homeSelection.value : awaySelection.value;
  const game = statsGame.value;
  const team = side === 'home' ? game?.homeTeam : game?.awayTeam;
  const opponent = side === 'home' ? game?.homeOpponentTeamId : game?.awayOpponentTeamId;
  if (id && id === (opponent ? 'opponent:' + opponent : team?.id) && team) return team.name;
  return entries.value.find(entry => entry.teamId === id)?.teamName
    ?? opponentOptions.value.find(option => option.id === id)?.label
    ?? t(side === 'home' ? 'ui.homeTeam' : 'ui.awayTeam');
}
function periodTotal(side: keyof PeriodInput) {
  const other = side === 'homeScore' ? 'awayScore' : 'homeScore';
  if (format.value?.mode === 'sets_won') return scores.value.filter(row =>
    row[side] !== null && row[other] !== null && row[side] > row[other]).length;
  return scores.value.reduce((sum, row) => sum + (row[side] ?? 0), 0);
}
const canAddPeriod = computed(() => {
  const rule = format.value;
  if (!rule || rowCount.value >= 50) return false;
  if (rule.mode === 'sum') return true;
  return rowCount.value < 2 * rule.setsToWin - 1 &&
    Math.max(periodTotal('homeScore'), periodTotal('awayScore')) < rule.setsToWin;
});
function ensureRows(count: number) {
  while (scores.value.length < count) scores.value.push({ homeScore: null, awayScore: null });
}
function editPeriod(number: number, side: keyof PeriodInput, value: string | null | undefined) {
  ensureRows(number);
  scores.value[number - 1]![side] = value == null || value === '' ? null : Number(value);
}
const activeGames = computed(() => games.value.filter((game) =>
  !selectedSeason.value || game.seasonId === selectedSeason.value,
));
const statusLabels = computed<Record<GameStatus, string>>(() => ({
  scheduled: t('ui.scheduled'), in_progress: t('ui.inProgress'),
  completed: t('ui.completed'), cancelled: t('ui.cancelled'),
}));

async function loadGames() {
  const first = await gamesApi.listClubGames(props.clubId, undefined, { teamId: props.teamId });
  if (!props.teamId) return first.items;
  const items = first.items;
  let offset = first.page?.nextOffset;
  while (offset != null) {
    const page = await gamesApi.listClubGames(props.clubId, undefined, { teamId: props.teamId, offset });
    items.push(...page.items);
    offset = page.page.nextOffset;
  }
  return items;
}
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, c, g] = await Promise.all([
      gamesApi.listSeasons(props.sportCode),
      gamesApi.listCompetitions(undefined, props.clubId),
      loadGames(),
    ]);
    seasons.value = s.items;
    editions.value = c.items.filter((edition) => edition.sportCode === props.sportCode);
    games.value = g;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.gamesLoadFailed');
  } finally {
    loading.value = false;
  }
}
async function loadEntries() {
  const request = ++entryRequest;
  entries.value = [];
  opponentEntries.value = [];
  entriesReady.value = false;
  const edition = draft.competitionSeasonId;
  const clubId = props.clubId;
  if (!edition) return;
  try {
    const result = await gamesApi.listEntries(edition, clubId);
    if (request !== entryRequest) return;
    entries.value = result.items;
    opponentEntries.value = result.opponentEntries;
    entriesReady.value = true;
  } catch (cause) {
    if (request === entryRequest) error.value = cause instanceof Error ? cause.message : t('ui.competitionsLoadFailed');
  }
}
function chooseEdition(value: unknown) {
  const id = String(value ?? '');
  if (id === draft.competitionSeasonId) return;
  chooseParticipant('home', '');
  chooseParticipant('away', '');
  draft.phaseId = null;
  draft.competitionSeasonId = id;
  // Editions in this editor belong to one sport. Use the newly selected edition's rule.
  draft.resultFormat = editions.value.find(edition => edition.competitionSeasonId === id)?.resultFormat ?? null;
}
watch(() => [draft.competitionSeasonId, props.clubId, editingFields.value], () => {
  if (editingFields.value) void loadEntries();
}, { flush: 'post' });
watch(() => [draft.competitionSeasonId, editorOpen.value && editingFields.value] as const, async ([id, open], _old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  gamePhases.value = [];
  phaseLoadFailed.value = false;
  if (!id || !open) return;
  try {
    const { items } = await gamesApi.listCompetitionPhases(id, 'edition', props.clubId);
    if (current) gamePhases.value = items;
  } catch {
    if (current) phaseLoadFailed.value = true;
  }
});
watch(() => [props.clubId, props.sportCode], () => { opponents.value = []; statsGame.value = null; editorOpen.value = false; editing.value = null; void load(); void loadOpponents(); });
onMounted(() => { void load(); void loadOpponents(); });

function resetDraft() {
  Object.assign(draft, {
    competitionSeasonId: gameEditions.value[0]?.competitionSeasonId ?? '',
    phaseId: null,
    homeTeamId: null, awayTeamId: null, homeOpponentTeamId: undefined, awayOpponentTeamId: undefined, startsAt: '', venue: null,
    status: 'scheduled', homeScore: null, awayScore: null,
    wentOvertime: false, notes: null, published: false, periods: [],
  } satisfies GameDraft);
  draft.resultFormat = null;
  scores.value = [];
  localDate.value = '';
}
function chooseGameSection(value: unknown) {
  selectGameSection(value);
  if (props.gameId && props.openedGameSection !== gameSection.value) {
    emit('select-game', props.gameId, gameSection.value);
  }
}
function newGame() {
  if (!canCreate.value) return;
  editing.value = null;
  statsGame.value = null;
  visitedStats.value = false;
  gameSection.value = 'details';
  resetDraft();
  editingFields.value = true;
  editorOpen.value = true;
}
async function openGame(id: string, section: GameSection) {
  editingFields.value = false;
  const request = ++editorRequest;
  editorLoading.value = true;
  try {
    const details = await gamesApi.getGame(id);
    if (request !== editorRequest || props.gameId !== id) return;
    editing.value = details.id;
    statsGame.value = details;
    visitedStats.value = false;
    gameSection.value = 'details';
    selectGameSection(section);
    editorOpen.value = true;
  } catch (cause) {
    if (request === editorRequest) error.value = cause instanceof Error ? cause.message : t('ui.gameLoadFailed');
  } finally {
    if (request === editorRequest) editorLoading.value = false;
  }
}
function startEditing() {
  const details = statsGame.value;
  if (!details || !canEdit.value) return;
  Object.assign(draft, {
    competitionSeasonId: details.competitionSeasonId,
    phaseId: details.phaseId ?? null,
    homeTeamId: details.homeTeam.id, awayTeamId: details.awayTeam.id,
    homeOpponentTeamId: details.homeOpponentTeamId, awayOpponentTeamId: details.awayOpponentTeamId,
    startsAt: details.startsAt, venue: details.venue,
    status: details.status, homeScore: details.homeScore,
    awayScore: details.awayScore, wentOvertime: details.wentOvertime,
    notes: details.notes, published: details.published,
    resultFormat: details.resultFormat ?? null, periods: details.periods ?? [],
  } satisfies GameDraft);
  scores.value = (details.periods ?? []).map(({ homeScore, awayScore }) => ({ homeScore, awayScore }));
  const d = new Date(details.startsAt);
  const timezoneOffset = d.getTimezoneOffset() * 60_000;
  localDate.value = new Date(d.getTime() - timezoneOffset).toISOString().slice(0, 16);
  editingFields.value = true;
}
watch(() => props.gameId, (id) => {
  if (!id) { closeGame(false); return; }
  void openGame(id, props.openedGameSection);
}, { immediate: true });
watch(() => props.openedGameSection, (section) => {
  if (props.gameId === editing.value) selectGameSection(section);
});
function changeStatus(status: string) {
  draft.status = status as GameStatus;
  if (status === 'scheduled' || status === 'cancelled') {
    draft.homeScore = null;
    draft.awayScore = null;
    draft.periods = [];
    scores.value = [];
    draft.wentOvertime = false;
  }
}
function changeScore(side: 'homeScore' | 'awayScore', value: unknown) {
  draft[side] = value === '' || value === null || value === undefined ? null : Number(value);
}
async function saveGame() {
  if (!draft.competitionSeasonId || !validParticipants.value ||
      !localDate.value || saving.value || !periods.value) return;
  saving.value = true;
  error.value = '';
  try {
    const startsAt = new Date(localDate.value).toISOString();
    const input: GameDraft = { ...draft, startsAt, periods: periods.value };
    if (input.periods.length) {
      input.homeScore = periodTotal('homeScore');
      input.awayScore = periodTotal('awayScore');
      input.wentOvertime = input.periods.some(period => period.kind === 'overtime');
    }
    if (editing.value) await gamesApi.updateGame(editing.value, input);
    else await gamesApi.createGame(input);
    closeGame();
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.gameSaveFailed');
  } finally {
    saving.value = false;
  }
}
async function deleteGame() {
  if (!editing.value || !window.confirm(t('ui.deleteGameConfirm'))) return;
  saving.value = true;
  try {
    await gamesApi.deleteGame(editing.value);
    closeGame();
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.gameDeleteFailed');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div class="games-toolbar">
      <IonSelect :aria-label="t('ui.season')" :label="t('ui.season')" label-placement="stacked"
        :value="selectedSeason"
        @ionChange="selectedSeason = String($event.detail.value ?? '')">
        <IonSelectOption value="">{{ t('ui.allSeasons') }}</IonSelectOption>
        <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
          {{ season.label }}
        </IonSelectOption>
      </IonSelect>
      <IonButton v-if="canCreate && !teamId" @click="newGame">{{ t('ui.gameSchedule') }}</IonButton>
    </div>
    <IonSpinner v-if="loading || editorLoading" name="crescent" />
    <p v-else-if="!activeGames.length">{{ t('ui.noGames') }}</p>
    <IonCard v-for="game in activeGames" :key="game.id">
      <IonCardHeader>
        <GameMatchup :game="game" />
      </IonCardHeader>
      <IonCardContent>
        <p v-if="game.phaseName">{{ game.phaseName }}</p>
        <p v-if="game.venue">{{ game.venue }}</p>
        <IonButton expand="block" fill="outline" @click="emit('select-game', game.id, 'details')">
          {{ t('ui.open') }}
        </IonButton>
      </IonCardContent>
    </IonCard>

    <IonModal class="game-editor" :is-open="editorOpen"
      @didDismiss="closeGame(); statsGame = null; visitedStats = false">
      <IonHeader>
        <DetailHeader :title="statsGame ? statsGame.homeTeam.name + ' – ' + statsGame.awayTeam.name : t('ui.gameSchedule')"
          :edit-label="statsGame && canEdit && !editingFields ? t('ui.edit') : undefined"
          :disabled="saving" @back="closeGame()" @edit="startEditing" />
      </IonHeader>
      <IonContent class="ion-padding">
        <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
        <IonSegment v-if="editing" :value="gameSection" @ionChange="chooseGameSection($event.detail.value)">
          <IonSegmentButton value="details"><IonLabel>{{ t('ui.gameDetailsSection') }}</IonLabel></IonSegmentButton>
          <IonSegmentButton value="result"><IonLabel>{{ t('ui.gameResultSection') }}</IonLabel></IonSegmentButton>
          <IonSegmentButton v-if="editableStatTeams.length" value="statistics">
            <IonLabel>{{ t('ui.gameStatisticsSection') }}</IonLabel>
          </IonSegmentButton>
        </IonSegment>
        <GameStatsPanel v-if="statsGame && visitedStats" v-show="gameSection === 'statistics'"
          :key="statsGame.id" :game-id="statsGame.id" :teams="editableStatTeams" :editable="editingFields && canEdit" />
        <template v-if="statsGame && !editingFields && gameSection !== 'statistics'">
          <GameMatchup :game="statsGame" class="game-summary" :hide-periods="gameSection === 'result'" />
          <GamePeriodTable v-if="gameSection === 'result' && statsGame.periods?.length"
            :rows="statsGame.periods" :format="statsGame.resultFormat"
            :home="statsGame.homeTeam.name" :away="statsGame.awayTeam.name" />
          <IonList>
            <IonItem><IonLabel>{{ t('ui.status') }}</IonLabel><IonNote slot="end">{{ statusLabels[statsGame.status] }}</IonNote></IonItem>
            <template v-if="gameSection === 'details'">
              <IonItem v-if="statsGame.phaseName"><IonLabel>{{ t('ui.phase') }}</IonLabel><IonNote slot="end">{{ statsGame.phaseName }}</IonNote></IonItem>
              <IonItem v-if="statsGame.venue"><IonLabel>{{ t('ui.venue') }}</IonLabel><IonNote slot="end">{{ statsGame.venue }}</IonNote></IonItem>
              <IonItem v-if="statsGame.notes"><IonLabel class="ion-text-wrap"><h3>{{ t('ui.notes') }}</h3><p>{{ statsGame.notes }}</p></IonLabel></IonItem>
              <IonItem><IonLabel>{{ t(statsGame.published ? 'ui.publicVisible' : 'ui.private') }}</IonLabel></IonItem>
            </template>
          </IonList>
        </template>
        <template v-if="editingFields && gameSection !== 'statistics'">
        <IonList v-if="!editing || gameSection === 'details'">
          <IonItem>
            <IonSelect :label="t('ui.competitionSeason')" label-placement="stacked"
              :value="draft.competitionSeasonId"
              @ionChange="chooseEdition($event.detail.value)">
              <IonSelectOption v-for="edition in gameEditions"
                :key="edition.competitionSeasonId ?? edition.id" :value="edition.competitionSeasonId">
                {{ edition.editionName }} · {{ seasons.find((s) => s.id === edition.seasonId)?.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem v-if="gamePhases.length">
            <IonSelect :label="t('ui.phase')" label-placement="stacked" :value="draft.phaseId ?? ''"
              @ionChange="draft.phaseId = String($event.detail.value ?? '') || null">
              <IonSelectOption value="">{{ t('ui.competitionPhaseUnassigned') }}</IonSelectOption>
              <IonSelectOption v-for="phase in gamePhases" :key="phase.id" :value="phase.id">{{ phase.name }}</IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem v-else-if="phaseLoadFailed">
            <IonNote role="alert">{{ t('ui.competitionPhasesLoadFailed') }}</IonNote>
          </IonItem>
          <IonItem>
            <IonSelect :label="t('ui.homeTeam')" label-placement="stacked" :value="homeSelection"
              @ionChange="chooseParticipant('home', $event.detail.value)">
              <IonSelectOption v-for="entry in entries" :key="entry.teamId" :value="entry.teamId">
                {{ entry.teamName }}
              </IonSelectOption>
              <IonSelectOption v-for="option in opponentOptions" :key="option.id" :value="option.id">
                {{ option.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonSelect :label="t('ui.awayTeam')" label-placement="stacked" :value="awaySelection"
              @ionChange="chooseParticipant('away', $event.detail.value)">
              <IonSelectOption v-for="entry in entries" :key="entry.teamId" :value="entry.teamId">
                {{ entry.teamName }}
              </IonSelectOption>
              <IonSelectOption v-for="option in opponentOptions" :key="option.id" :value="option.id">
                {{ option.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonInput type="datetime-local" :label="t('ui.gameStart')" label-placement="stacked"
              :value="localDate" @ionInput="localDate = String($event.detail.value ?? '')" />
          </IonItem>
          <IonItem>
            <IonInput :label="t('ui.venue')" label-placement="stacked"
              :value="draft.venue ?? ''" @ionInput="draft.venue = String($event.detail.value ?? '') || null" />
          </IonItem>
        </IonList>
        <IonList v-if="!editing || gameSection === 'result'">
          <IonItem>
            <IonSelect :label="t('ui.status')" label-placement="stacked" :value="draft.status"
              @ionChange="changeStatus(String($event.detail.value))">
              <IonSelectOption v-for="(label, code) in statusLabels" :key="code" :value="code">
                {{ label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <template v-if="draft.status === 'completed' || draft.status === 'in_progress'">
            <IonItem>
              <IonInput :label="t('ui.homeScore')" label-placement="stacked" type="number" min="0"
                :readonly="breakdownStarted" :value="breakdownStarted ? periodTotal('homeScore') : draft.homeScore" @ionInput="changeScore('homeScore', $event.detail.value)" />
            </IonItem>
            <IonItem>
              <IonInput :label="t('ui.awayScore')" label-placement="stacked" type="number" min="0"
                :readonly="breakdownStarted" :value="breakdownStarted ? periodTotal('awayScore') : draft.awayScore" @ionInput="changeScore('awayScore', $event.detail.value)" />
            </IonItem>
            <template v-if="format">
              <IonNote>{{ t('ui.periodTotals') }}</IonNote>
              <GamePeriodTable editable :format="format" :rows="periodRows" :home="participantName('home')"
                :away="participantName('away')" @change="editPeriod" />
              <IonButton v-if="canAddPeriod" fill="outline" size="small" @click="ensureRows(rowCount + 1)">
                {{ t(format.mode === 'sets_won' ? 'ui.addSet' : 'ui.addPeriod') }}
              </IonButton>
              <IonButton v-if="rowCount > minimumPeriods" fill="clear" size="small" @click="scores.pop()">
                {{ t(format.mode === 'sets_won' ? 'ui.removeLastSet' : 'ui.removeLastPeriod') }}
              </IonButton>
            </template>
          </template>
        </IonList>
        <IonList v-if="!editing || gameSection === 'details'">
          <IonItem>
            <IonTextarea :label="t('ui.notes')" label-placement="stacked" :auto-grow="true"
              :value="draft.notes ?? ''" @ionInput="draft.notes = String($event.detail.value ?? '') || null" />
          </IonItem>
          <IonItem>
            <IonToggle :checked="draft.published"
              @ionChange="draft.published = Boolean($event.detail.checked)">
              {{ t('ui.publicShow') }}
            </IonToggle>
          </IonItem>
        </IonList>
        <IonButton expand="block" :disabled="saving || !draft.competitionSeasonId ||
          !validParticipants || !periods ||
          !localDate" @click="saveGame">
          {{ saving ? t('ui.saving') : t('ui.gameSave') }}
        </IonButton>
        <IonButton v-if="editing && canCreate && gameSection === 'details'" color="danger" fill="outline"
          expand="block" :disabled="saving" @click="deleteGame">{{ t('ui.gameDelete') }}</IonButton>
        </template>
      </IonContent>
    </IonModal>
  </div>
</template>

<style scoped>
.game-summary { margin-block: 1rem; }
.games-toolbar { display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 12px; }
.games-toolbar ion-select { min-width: 180px; flex: 1; max-width: 340px; }
@media (min-width: 768px) {
  .game-editor { --width: min(94vw, 72rem); --height: min(91vh, 57rem); }
}
</style>
