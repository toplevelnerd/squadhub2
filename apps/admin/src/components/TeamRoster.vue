<script setup lang="ts">
import TeamStatistics from './TeamStatistics.vue';
import TeamPlayerStatsGrid from './TeamPlayerStatsGrid.vue';
import PlayersManager from './PlayersManager.vue';
import { addOutline, arrowBackOutline } from 'ionicons/icons';
import type { TeamRecord } from '../services/catalogApi.js';
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonButtons, IonChip, IonContent, IonHeader, IonIcon, IonInput, IonModal, IonTitle, IonToolbar,
  IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonSpinner,
} from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { federationsApi, type FederationRule } from '../services/federationsApi.js';
import { isCurrentSeason } from '../services/seasonInterval.js';
import { playersApi, type Player, type RosterEntry } from '../services/playersApi.js';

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
const metadataBusy = ref(false);
const rosterBusy = ref(false);
const saving = ref(false);
const error = ref('');
const feedback = ref('');
const assignmentOpen = ref(false);
const playerEditor = ref<InstanceType<typeof PlayersManager> | null>(null);
const rosterContext = computed(() => selectedSeason.value ? { teamId: props.teamId, seasonId: selectedSeason.value } : undefined);
const canDismissAssignment = async () => !saving.value;
const addPlayerId = ref('');
const externalPlayerId = ref('');
const jersey = ref<number | null>(null);
const position = ref('');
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
  externalPlayerId.value = '';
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
      canManage.value ? playersApi.list(props.clubId) : Promise.resolve({ items: [] }),
    ]);
    if (request !== metadataRequest) return;
    seasons.value = allSeasons.items;
    players.value = clubPlayers.items;
    const now = new Date();
    selectedSeason.value = seasons.value.find((season) => isCurrentSeason(season, now))?.id ?? '';
    await loadRoster();
  } catch (cause) {
    if (request === metadataRequest) error.value = describe(cause);
  } finally {
    if (request === metadataRequest) metadataBusy.value = false;
  }
}
async function loadRoster() {
  const request = ++rosterRequest;
  const teamId = props.teamId;
  const seasonId = selectedSeason.value;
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
    if (request === rosterRequest && teamId === props.teamId && seasonId === selectedSeason.value) {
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
  void loadRoster();
}
watch(() => [props.clubId, props.teamId, props.sportCode, canManage.value], () => void loadMetadata(), { immediate: true });

async function addPlayer(crossClub: boolean) {
  const teamId = props.teamId;
  const seasonId = selectedSeason.value;
  const playerId = crossClub ? externalPlayerId.value.trim() : addPlayerId.value;
  if (!canManage.value || !seasonId || !playerId || saving.value || rosterBusy.value ||
      (!crossClub && !ownCandidates.value.some((player) => player.id === playerId))) return;
  saving.value = true;
  error.value = '';
  feedback.value = '';
  try {
    const input = { playerId, teamId, seasonId, jerseyNumber: jersey.value, position: position.value.trim() || null };
    if (crossClub) await playersApi.requestCross(input);
    else await playersApi.assignOwn(input);
    if (teamId !== props.teamId || seasonId !== selectedSeason.value) return;
    resetAssignment();
    feedback.value = crossClub ? t('ui.rosterRequestSent') : t('ui.rosterPlayerAdded');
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
    const result = await playersApi.list(clubId);
    if (request === metadataRequest && clubId === props.clubId) players.value = result.items;
  } catch (cause) {
    if (request === metadataRequest) error.value = describe(cause);
  }
}
function openAssignment() {
  if (!canManage.value || !selectedSeason.value || rosterBusy.value) return;
  resetAssignment();
  assignmentOpen.value = true;
}
</script>

<template>
  <section :aria-busy="metadataBusy || rosterBusy">
      <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
      <p v-if="feedback" class="notice" role="status">{{ feedback }}</p>
      <IonSpinner v-if="metadataBusy" name="crescent" />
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
        <TeamStatistics v-else-if="tab === 'dashboard'" :key="teamId + ':' + selectedSeason + ':dashboard'"
          mode="dashboard" :team-id="teamId" :season-id="selectedSeason" />
        <template v-else-if="tab === 'playerStats'">
          <TeamStatistics :key="teamId + ':' + selectedSeason + ':players'" mode="players"
            :team-id="teamId" :season-id="selectedSeason" :player="selectedPlayer" :roster-busy="rosterBusy" />
          <TeamPlayerStatsGrid :team-id="teamId" :season-id="selectedSeason" :roster="roster"
            :active-player-id="selectedPlayerId" @select-player="selectedPlayerId = $event" />
        </template>
        <template v-else>
          <PlayersManager ref="playerEditor" embedded :roster-context="rosterContext" :open-player-id="profilePlayerId" :club-id="clubId" :sport-code="sportCode"
            :teams="teams" @close-profile="emit('select-profile', null)" @profile-saved="refreshPlayers"
            @assign-existing="openAssignment" />
          <div class="records-toolbar team-toolbar">
            <h3>{{ t('ui.seasonRoster') }}</h3>
            <IonButton v-if="canManage" fill="clear" :disabled="rosterBusy" :aria-label="t('ui.playerCreate')"
              @click="playerEditor?.openCreate()"><IonIcon slot="icon-only" :icon="addOutline" /></IonButton>
          </div>
          <IonSpinner v-if="rosterBusy" name="crescent" />
          <template v-else>
          <IonList v-if="roster.length" class="records-list">
            <IonItem v-for="entry in roster" :key="entry.playerId" button :detail="true"
              @click="emit('select-profile', entry.playerId)">
              <IonNote v-if="entry.jerseyNumber !== null" slot="start" class="roster-number">#{{ entry.jerseyNumber }}</IonNote>
              <IonLabel>
                <h2>{{ entry.firstName }} {{ entry.lastName }}</h2>
                <p>{{ entry.position ?? t('ui.noPosition') }}</p>
              </IonLabel>
              <IonChip v-if="entry.primary" slot="end">{{ t('ui.primary') }}</IonChip>
            </IonItem>
          </IonList>
          <p v-else class="empty">{{ t('ui.noRoster') }}</p>
          <IonModal v-if="canManage" class="roster-assignment-editor" :is-open="assignmentOpen"
            :can-dismiss="canDismissAssignment" @didDismiss.stop="assignmentOpen = false">
            <IonHeader><IonToolbar>
              <IonButtons slot="start"><IonButton :disabled="saving" :aria-label="t('ui.close')"
                @click="assignmentOpen = false"><IonIcon slot="icon-only" :icon="arrowBackOutline" /></IonButton></IonButtons>
              <IonTitle>{{ t('ui.rosterAssignment') }}</IonTitle>
            </IonToolbar></IonHeader>
            <IonContent class="ion-padding">
            <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
            <IonList>
              <IonItem><IonInput :label="t('ui.jerseyNumber')" label-placement="stacked" type="number"
                :value="jersey" @ionInput="jersey = $event.detail.value ? Number($event.detail.value) : null" /></IonItem>
              <IonItem><IonInput :label="t('ui.position')" label-placement="stacked" :value="position"
                @ionInput="position = String($event.detail.value ?? '')" /></IonItem>
            </IonList>
            <div class="roster-forms">
              <div>
                <IonItem v-if="ageRules.length > 1">
                  <IonSelect :label="t('ui.federationForAge')" label-placement="stacked" :value="activeRule"
                    :disabled="saving" @ionChange="activeRule = String($event.detail.value ?? ''); addPlayerId = ''">
                    <IonSelectOption v-for="rule in ageRules" :key="rule.id" :value="rule.id">{{ rule.name }}</IonSelectOption>
                  </IonSelect>
                </IonItem>
                <p v-if="ageRule?.firstEligibleBirthDate" class="notice">
                  {{ t('ui.ageCandidateBoundary', { federation: ageRule.name, date: ageRule.firstEligibleBirthDate }) }}
                </p>
                <p v-else-if="ruleLoadFailed" class="notice danger" role="alert">{{ t('ui.ageRuleLoadFailed') }}</p>
                <p v-else-if="ruleHasNoCutoff" class="empty">{{ t('ui.noRuleForRoster') }}</p>
                <IonItem>
                  <IonSelect :label="t('ui.ownPlayer')" label-placement="stacked" :value="addPlayerId"
                    :disabled="chooseAgeRule || ruleLoadFailed || !ownCandidates.length"
                    @ionChange="addPlayerId = String($event.detail.value ?? '')">
                    <IonSelectOption v-for="player in ownCandidates" :key="player.id" :value="player.id">
                      {{ player.firstName }} {{ player.lastName }}
                    </IonSelectOption>
                  </IonSelect>
                </IonItem>
                <IonButton :disabled="saving || !addPlayerId" @click="addPlayer(false)">{{ t('ui.addOwnPlayer') }}</IonButton>
              </div>
              <div>
                <IonItem><IonInput :label="t('ui.externalPlayerId')" label-placement="stacked"
                  :value="externalPlayerId" @ionInput="externalPlayerId = String($event.detail.value ?? '')" /></IonItem>
                <IonNote>{{ t('ui.otherClubPlayerHelp') }}</IonNote><br />
                <IonButton :disabled="saving || !externalPlayerId.trim()" fill="outline"
                  @click="addPlayer(true)">{{ t('ui.requestApproval') }}</IonButton>
              </div>
            </div>
            </IonContent>
          </IonModal>
          </template>
        </template>
      </template>
  </section>
</template>

<style scoped>
.roster-number { min-width: 2.5rem; font-weight: 600; }
</style>
<style>
ion-modal.roster-assignment-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
