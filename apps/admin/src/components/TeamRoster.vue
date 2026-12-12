<script setup lang="ts">
import TeamStatistics from './TeamStatistics.vue';
import TeamPlayerStatsGrid from './TeamPlayerStatsGrid.vue';
import StatisticsFilters from './StatisticsFilters.vue';
import PlayerAvatar from './PlayerAvatar.vue';
import PlayersManager from './PlayersManager.vue';
import { addOutline, arrowBackOutline } from 'ionicons/icons';
import type { TeamRecord } from '../services/catalogApi.js';
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonButtons, IonChip, IonContent, IonHeader, IonIcon, IonInput, IonModal, IonTitle, IonToolbar,
  IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner,
} from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Season, type TeamStatisticsSeason } from '../services/gamesApi.js';
import { federationsApi, type FederationRule } from '../services/federationsApi.js';
import { isCurrentSeason } from '../services/seasonInterval.js';
import { playersApi, type Player, type RosterEntry } from '../services/playersApi.js';
import type { StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{ clubId: string; teamId: string; sportCode: string; teams: TeamRecord[];
  tab: 'dashboard' | 'playerStats' | 'players'; profilePlayerId: string | null }>();
const emit = defineEmits<{ 'select-profile': [id: string | null] }>();
const { t } = useI18n({ useScope: 'global' });
const seasons = ref<Season[]>([]);
const players = ref<Player[]>([]);
const roster = ref<RosterEntry[]>([]);
const selectedPlayerId = ref('');
const selectedPlayer = computed(() => roster.value.find((entry) => entry.playerId === selectedPlayerId.value));
const selectedSeason = ref('');
const statisticsSeasons = ref<TeamStatisticsSeason[]>([]);
const statisticsOptionsBusy = ref(false);
const statisticsOptionsVersion = ref(0);
const statisticsOptionsFailed = ref(false);
const statisticsSeason = computed(() => statisticsSeasons.value.find(({ id }) => id === selectedSeason.value)
  ?? statisticsSeasons.value.find((season) => isCurrentSeason(season, new Date()))
  ?? statisticsSeasons.value[0]);
const activeSeason = computed(() => props.tab === 'players' ? selectedSeason.value : statisticsSeason.value?.id ?? '');
const chosenScope = ref<StatisticsScope>({});
const friendlyScope: StatisticsScope = { matchScope: 'friendly' };
const statisticsScope = computed<StatisticsScope>({
  get() {
    const editions = statisticsSeason.value?.editions;
    return !chosenScope.value.matchScope && editions?.length && editions.every(({ kind }) => kind === 'friendly')
      ? friendlyScope : chosenScope.value;
  },
  set(scope) { chosenScope.value = scope; },
});
const metadataBusy = ref(false);
const rosterBusy = ref(false);
const saving = ref(false);
const error = ref('');
const feedback = ref('');
const assignmentOpen = ref(false);
const canDismissAssignment = async () => !saving.value;
const addPlayerId = ref('');
const jersey = ref<number | null>(null);
const position = ref('');
const validJersey = computed(() => jersey.value === null ||
  Number.isInteger(jersey.value) && jersey.value >= 0 && jersey.value <= 999);
const clubRole = computed(() => authProfile.value?.clubRoles.find((membership) => membership.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const ageRules = ref<FederationRule[]>([]);
const activeRule = ref('');
const ruleLoadFailed = ref(false);
const ageRule = computed(() => ageRules.value.find((rule) => rule.id === activeRule.value));
const chooseAgeRule = computed(() => ageRules.value.length > 1 && !ageRule.value);
const ruleHasNoCutoff = computed(() => ageRules.value.length === 0 ||
  Boolean(ageRule.value && !ageRule.value.firstEligibleBirthDate));
const ownCandidates = computed(() => {
  if (chooseAgeRule.value || ruleLoadFailed.value) return [];
  const first = ageRule.value?.firstEligibleBirthDate;
  return players.value.filter((player) => player.homeClubId === props.clubId &&
    !roster.value.some((entry) => entry.playerId === player.id) &&
    (!first || (player.birthDate !== null && player.birthDate >= first)));
});
let metadataRequest = 0;
let rosterRequest = 0;

function describe(cause: unknown) {
  return cause instanceof Error ? cause.message : t('ui.actionFailed');
}
function resetAssignment() {
  addPlayerId.value = '';
  jersey.value = null;
  position.value = '';
  feedback.value = '';
}
async function loadMetadata() {
  const request = ++metadataRequest;
  ++rosterRequest;
  metadataBusy.value = true;
  rosterBusy.value = false;
  error.value = '';
  roster.value = [];
  seasons.value = [];
  players.value = [];
  selectedSeason.value = '';
  selectedPlayerId.value = '';
  assignmentOpen.value = false;
  resetAssignment();
  try {
    const [allSeasons, clubPlayers] = await Promise.all([
      gamesApi.listSeasons(props.sportCode),
      canManage.value ? playersApi.listAll(props.clubId) : Promise.resolve([]),
    ]);
    if (request !== metadataRequest) return;
    seasons.value = allSeasons.items;
    players.value = clubPlayers;
    const now = new Date();
    selectedSeason.value = seasons.value.find((season) => isCurrentSeason(season, now))?.id ?? '';
  } catch (cause) {
    if (request === metadataRequest) error.value = describe(cause);
  } finally {
    if (request === metadataRequest) metadataBusy.value = false;
  }
}
async function loadRoster() {
  const request = ++rosterRequest;
  const teamId = props.teamId;
  const seasonId = activeSeason.value;
  roster.value = [];
  ageRules.value = [];
  activeRule.value = '';
  ruleLoadFailed.value = false;
  rosterBusy.value = Boolean(seasonId);
  if (!seasonId) return;
  try {
    const [result, rules] = await Promise.all([
      playersApi.roster(teamId, seasonId),
      canManage.value ? federationsApi.rosterRules(teamId, seasonId).catch(() => null) : Promise.resolve({ items: [] }),
    ]);
    if (request === rosterRequest && teamId === props.teamId && seasonId === activeSeason.value) {
      roster.value = result.items;
      if (!result.items.some((entry) => entry.playerId === selectedPlayerId.value)) {
        selectedPlayerId.value = result.items[0]?.playerId ?? '';
      }
      ruleLoadFailed.value = rules === null;
      ageRules.value = rules?.items ?? [];
      activeRule.value = ageRules.value.length === 1 ? ageRules.value[0].id : '';
    }
  } catch (cause) {
    if (request === rosterRequest) error.value = describe(cause);
  } finally {
    if (request === rosterRequest) rosterBusy.value = false;
  }
}
function chooseSeason(seasonId: string) {
  if (saving.value || selectedSeason.value === seasonId) return;
  assignmentOpen.value = false;
  selectedSeason.value = seasonId;
  selectedPlayerId.value = '';
  error.value = '';
  resetAssignment();
}
watch(() => [props.clubId, props.teamId, props.sportCode, canManage.value], () => void loadMetadata(), { immediate: true });
watch(() => [props.teamId, statisticsOptionsVersion.value] as const, async ([id], old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  statisticsOptionsBusy.value = true;
  statisticsOptionsFailed.value = false;
  if (old?.[0] !== id) statisticsSeasons.value = [];
  try {
    const { items } = await gamesApi.teamStatisticsOptions(id);
    if (current) statisticsSeasons.value = items;
  } catch {
    if (current) statisticsOptionsFailed.value = true;
  } finally {
    if (current) statisticsOptionsBusy.value = false;
  }
}, { immediate: true });
watch(activeSeason, () => {
  chosenScope.value = {};
  selectedPlayerId.value = '';
});
watch(() => metadataBusy.value ? '' : activeSeason.value, () => {
  if (!metadataBusy.value) void loadRoster();
});

async function addPlayer() {
  const teamId = props.teamId;
  const seasonId = selectedSeason.value;
  const playerId = addPlayerId.value;
  if (!canManage.value || !seasonId || saving.value || rosterBusy.value || !validJersey.value ||
      !ownCandidates.value.some((player) => player.id === playerId)) return;
  saving.value = true;
  error.value = '';
  feedback.value = '';
  try {
    const input = { playerId, teamId, seasonId, jerseyNumber: jersey.value, position: position.value.trim() || null };
    await playersApi.assignOwn(input);
    if (teamId !== props.teamId || seasonId !== selectedSeason.value) return;
    resetAssignment();
    feedback.value = t('ui.rosterPlayerAdded');
    if (!statisticsSeasons.value.some(({ id }) => id === seasonId)) statisticsOptionsVersion.value++;
    saving.value = false;
    assignmentOpen.value = false;
    await loadRoster();
  } catch (cause) {
    if (teamId === props.teamId && seasonId === selectedSeason.value) error.value = describe(cause);
  } finally { saving.value = false; }
}
async function refreshPlayers() {
  const clubId = props.clubId;
  const request = ++metadataRequest;
  await loadRoster();
  if (!canManage.value) return;
  try {
    const result = await playersApi.listAll(clubId);
    if (request === metadataRequest && clubId === props.clubId) players.value = result;
  } catch (cause) {
    if (request === metadataRequest) error.value = describe(cause);
  }
}
function openAssignment() {
  if (!canManage.value || !selectedSeason.value || rosterBusy.value) return;
  error.value = '';
  resetAssignment();
  assignmentOpen.value = true;
}
</script>

<template>
  <section :aria-busy="metadataBusy || rosterBusy || (tab !== 'players' && statisticsOptionsBusy)">
      <p v-if="error && !assignmentOpen" class="notice danger" role="alert">{{ error }}</p>
      <p v-if="feedback" class="notice" role="status">{{ feedback }}</p>
      <IonSpinner v-if="metadataBusy" name="crescent" />
      <template v-else>
        <div v-if="tab !== 'players'" class="team-stats-view">
          <h3 v-if="tab === 'dashboard'" class="statistics-title">{{ t('ui.teamStatsTitle') }}</h3>
          <IonSpinner v-if="statisticsOptionsBusy" name="crescent" />
          <p v-else-if="statisticsOptionsFailed" class="notice danger" role="alert">{{ t('ui.statisticsFiltersFailed') }}</p>
          <template v-else>
            <StatisticsFilters v-if="statisticsSeason" v-model="statisticsScope" :season-id="activeSeason" :sport-code="sportCode"
              :season-label="statisticsSeason.label" :team-editions="statisticsSeason.editions">
              <template #season>
                <IonItem>
                  <IonSelect :label="t('ui.season')" label-placement="stacked" :value="activeSeason"
                    :disabled="saving" @ionChange="chooseSeason(String($event.detail.value ?? ''))">
                    <IonSelectOption v-for="season in statisticsSeasons" :key="season.id" :value="season.id">
                      {{ season.label }}
                    </IonSelectOption>
                  </IonSelect>
                </IonItem>
              </template>
            </StatisticsFilters>
            <TeamStatistics v-if="tab === 'dashboard'" :key="teamId + ':' + activeSeason + ':dashboard'"
              mode="dashboard" :team-id="teamId" :season-id="activeSeason" :scope="statisticsScope" />
            <template v-else>
              <TeamStatistics :key="teamId + ':' + activeSeason + ':players'" mode="players"
                :team-id="teamId" :season-id="activeSeason" :scope="statisticsScope"
                :player="selectedPlayer" :roster-busy="rosterBusy" />
              <TeamPlayerStatsGrid v-if="statisticsSeason && roster.length" :team-id="teamId" :season-id="activeSeason" :roster="roster"
                :scope="statisticsScope" :active-player-id="selectedPlayerId" @select-player="selectedPlayerId = $event" />
            </template>
          </template>
        </div>
        <template v-else>
          <IonItem v-if="seasons.length">
            <IonSelect :label="t('ui.season')" label-placement="stacked" :value="selectedSeason"
              :disabled="saving" @ionChange="chooseSeason(String($event.detail.value ?? ''))">
              <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
                {{ season.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <p v-if="!selectedSeason" class="empty">{{ seasons.length ? t('ui.selectRosterSeason') : t('ui.noSeasons') }}</p>
          <template v-else>
          <PlayersManager embedded :open-player-id="profilePlayerId" :club-id="clubId" :sport-code="sportCode"
            :teams="teams" @close-profile="emit('select-profile', null)" @profile-saved="refreshPlayers" />
          <div class="records-toolbar team-toolbar">
            <h3>{{ t('ui.seasonRoster') }}</h3>
            <IonButton v-if="canManage" fill="clear" :disabled="rosterBusy" :aria-label="t('ui.rosterAssignment')"
              @click="openAssignment"><IonIcon slot="icon-only" :icon="addOutline" /></IonButton>
          </div>
          <IonSpinner v-if="rosterBusy" name="crescent" />
          <template v-else>
          <IonList v-if="roster.length" class="records-list">
            <IonItem v-for="entry in roster" :key="entry.playerId" button :detail="true"
              @click="emit('select-profile', entry.playerId)">
              <PlayerAvatar slot="start" :first-name="entry.firstName" :last-name="entry.lastName" :portrait-url="entry.portraitUrl" />
              <IonLabel>
                <h2>{{ entry.firstName }} {{ entry.lastName }}</h2>
                <p><template v-if="entry.jerseyNumber != null">#{{ entry.jerseyNumber }} · </template>{{ entry.position || t('ui.noPosition') }}</p>
              </IonLabel>
              <IonChip v-if="entry.primary" slot="end">{{ t('ui.primary') }}</IonChip>
            </IonItem>
          </IonList>
          <p v-else class="empty">{{ t('ui.noRoster') }}</p>
          </template>
          <IonModal v-if="canManage" class="roster-assignment-editor" :is-open="assignmentOpen"
            :can-dismiss="canDismissAssignment" @didDismiss.stop="assignmentOpen = false">
            <IonHeader><IonToolbar>
              <IonButtons slot="start"><IonButton :disabled="saving" :aria-label="t('ui.close')"
                @click="assignmentOpen = false"><IonIcon slot="icon-only" :icon="arrowBackOutline" /></IonButton></IonButtons>
              <IonTitle>{{ t('ui.rosterAssignment') }}</IonTitle>
            </IonToolbar></IonHeader>
            <IonContent class="ion-padding">
              <p v-if="error || ruleLoadFailed" class="notice danger" role="alert">{{ error || t('ui.ageRuleLoadFailed') }}</p>
              <IonList>
                <IonItem v-if="ageRules.length > 1">
                  <IonSelect :label="t('ui.federationForAge')" label-placement="stacked" :value="activeRule"
                    :disabled="saving" @ionChange="activeRule = String($event.detail.value ?? ''); addPlayerId = ''">
                    <IonSelectOption v-for="rule in ageRules" :key="rule.id" :value="rule.id">{{ rule.name }}</IonSelectOption>
                  </IonSelect>
                </IonItem>
                <p v-if="ageRule?.firstEligibleBirthDate" class="notice">
                  {{ t('ui.ageCandidateBoundary', { federation: ageRule.name, date: ageRule.firstEligibleBirthDate }) }}
                </p>
                <p v-else-if="!ruleLoadFailed && ruleHasNoCutoff" class="empty">{{ t('ui.noRuleForRoster') }}</p>
                <IonItem>
                  <IonSelect :label="t('ui.rosterPlayer')" label-placement="stacked" :value="addPlayerId"
                    :disabled="saving || chooseAgeRule || ruleLoadFailed || !ownCandidates.length"
                    @ionChange="addPlayerId = String($event.detail.value ?? '')">
                    <IonSelectOption v-for="player in ownCandidates" :key="player.id" :value="player.id">
                      {{ player.firstName }} {{ player.lastName }}
                    </IonSelectOption>
                  </IonSelect>
                </IonItem>
                <IonItem><IonInput :label="t('ui.jerseyNumber')" label-placement="stacked" type="number"
                  min="0" max="999" step="1" :readonly="saving" :value="jersey"
                  @ionInput="jersey = $event.detail.value ? Number($event.detail.value) : null" /></IonItem>
                <IonItem><IonInput :label="t('ui.position')" label-placement="stacked" :maxlength="100"
                  :readonly="saving" :value="position" @ionInput="position = String($event.detail.value ?? '')" /></IonItem>
              </IonList>
              <IonButton expand="block" :disabled="saving || !addPlayerId || !validJersey"
                @click="addPlayer">{{ saving ? t('ui.saving') : t('ui.addRosterPlayer') }}</IonButton>
            </IonContent>
          </IonModal>
          </template>
        </template>
      </template>
  </section>
</template>

<style scoped>
.team-stats-view { container: team-stats / inline-size; }
.statistics-title { margin-bottom: 0; font-weight: 750; letter-spacing: -.02em; }
</style>
<style>
ion-modal.roster-assignment-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
