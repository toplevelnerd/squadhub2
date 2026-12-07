<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonChip, IonInput,
  IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonSpinner,
} from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { playersApi, type Player, type RosterEntry } from '../services/playersApi.js';

const props = defineProps<{ clubId: string; teamId: string; sportCode: string }>();
const { t } = useI18n({ useScope: 'global' });
const seasons = ref<Season[]>([]);
const players = ref<Player[]>([]);
const roster = ref<RosterEntry[]>([]);
const selectedSeason = ref('');
const metadataBusy = ref(false);
const rosterBusy = ref(false);
const saving = ref(false);
const error = ref('');
const feedback = ref('');
const addPlayerId = ref('');
const externalPlayerId = ref('');
const jersey = ref<number | null>(null);
const position = ref('');
const clubRole = computed(() => authProfile.value?.clubRoles.find((membership) => membership.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const ownCandidates = computed(() => players.value.filter((player) =>
  player.homeClubId === props.clubId && !roster.value.some((entry) => entry.playerId === player.id)));
let metadataRequest = 0;
let rosterRequest = 0;

function dayInSeasonZone(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}
function isCurrentSeason(season: Season, now: Date) {
  try {
    const today = dayInSeasonZone(now, season.timezone);
    return season.startsOn <= today && today < season.endsOn;
  } catch {
    return false;
  }
}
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
  rosterBusy.value = Boolean(seasonId);
  if (!seasonId) return;
  try {
    const result = await playersApi.roster(teamId, seasonId);
    if (request === rosterRequest && teamId === props.teamId && seasonId === selectedSeason.value) {
      roster.value = result.items;
    }
  } catch (cause) {
    if (request === rosterRequest) error.value = describe(cause);
  } finally {
    if (request === rosterRequest) rosterBusy.value = false;
  }
}
function chooseSeason(seasonId: string) {
  if (saving.value || selectedSeason.value === seasonId) return;
  selectedSeason.value = seasonId;
  error.value = '';
  resetAssignment();
  void loadRoster();
}
watch(() => [props.clubId, props.teamId, props.sportCode, canManage.value], () => void loadMetadata(), { immediate: true });

async function addPlayer(crossClub: boolean) {
  const teamId = props.teamId;
  const seasonId = selectedSeason.value;
  const playerId = crossClub ? externalPlayerId.value.trim() : addPlayerId.value;
  if (!canManage.value || !seasonId || !playerId || saving.value || rosterBusy.value) return;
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
    await loadRoster();
  } catch (cause) {
    if (teamId === props.teamId && seasonId === selectedSeason.value) error.value = describe(cause);
  } finally { saving.value = false; }
}
async function setPrimary(playerId: string) {
  const teamId = props.teamId;
  const seasonId = selectedSeason.value;
  if (!canManage.value || !seasonId || saving.value || rosterBusy.value) return;
  saving.value = true;
  error.value = '';
  feedback.value = '';
  try {
    await playersApi.setPrimary(playerId, seasonId, teamId);
    if (teamId === props.teamId && seasonId === selectedSeason.value) await loadRoster();
  } catch (cause) {
    if (teamId === props.teamId && seasonId === selectedSeason.value) error.value = describe(cause);
  } finally { saving.value = false; }
}
</script>

<template>
  <IonCard :aria-busy="metadataBusy || rosterBusy">
    <IonCardHeader><IonCardTitle>{{ t('ui.seasonRoster') }}</IonCardTitle></IonCardHeader>
    <IonCardContent>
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
        <IonSpinner v-else-if="rosterBusy" name="crescent" />
        <template v-else>
          <IonList v-if="roster.length" class="records-list">
            <IonItem v-for="entry in roster" :key="entry.playerId">
              <IonLabel>
                <h2>{{ entry.firstName }} {{ entry.lastName }}</h2>
                <p>{{ entry.position ?? t('ui.noPosition') }}
                  <span v-if="entry.jerseyNumber !== null"> · #{{ entry.jerseyNumber }}</span></p>
              </IonLabel>
              <IonChip v-if="entry.primary" slot="end">{{ t('ui.primary') }}</IonChip>
              <IonButton v-else-if="canManage" slot="end" size="small" fill="clear" :disabled="saving"
                @click="setPrimary(entry.playerId)">{{ t('ui.primary') }}</IonButton>
            </IonItem>
          </IonList>
          <p v-else class="empty">{{ t('ui.noRoster') }}</p>
          <div v-if="canManage" class="section-form">
            <h3>{{ t('ui.rosterAssignment') }}</h3>
            <IonList>
              <IonItem><IonInput :label="t('ui.jerseyNumber')" label-placement="stacked" type="number"
                :value="jersey" @ionInput="jersey = $event.detail.value ? Number($event.detail.value) : null" /></IonItem>
              <IonItem><IonInput :label="t('ui.position')" label-placement="stacked" :value="position"
                @ionInput="position = String($event.detail.value ?? '')" /></IonItem>
            </IonList>
            <div class="roster-forms">
              <div>
                <IonItem>
                  <IonSelect :label="t('ui.ownPlayer')" label-placement="stacked" :value="addPlayerId"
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
          </div>
        </template>
      </template>
    </IonCardContent>
  </IonCard>
</template>
