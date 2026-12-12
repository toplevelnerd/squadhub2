<script setup lang="ts">
import PlayerAvatar from './PlayerAvatar.vue';
import PlayerStatistics from './PlayerStatistics.vue';
import DetailHeader from './DetailHeader.vue';
import ImageCropField from './ImageCropField.vue';
import { addOutline } from 'ionicons/icons';
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonChip,
  IonInput, IonItem, IonList, IonModal, IonContent, IonHeader,
  IonToggle, IonLabel,
  IonSpinner, IonTextarea, IonSegment, IonSegmentButton, IonBadge, IonIcon, IonSelect, IonSelectOption,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { ApiError, type TeamRecord } from '../services/catalogApi.js';
import { authProfile } from '../services/auth.js';
import { playersApi, type Player, type PlayerListEntry, type PlayerDraft, type PlayerTeamAssignment } from '../services/playersApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  clubId: string; sportCode: string; teams: TeamRecord[]; embedded?: boolean; openPlayerId?: string | null;
}>();
const emit = defineEmits<{ 'close-profile': []; 'profile-saved': []; 'select-profile': [id: string] }>();
const players = ref<PlayerListEntry[]>([]);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const editorOpen = ref(false);
const edited = ref<string | null>(null);
const profileLoading = ref(false);
const profileError = ref('');
const profileName = ref('');
const profileEditing = ref(false);
const croppingPortrait = ref(false);
const homeClubId = ref<string | null>(null);
const onLoan = ref(false);
const loanClubs = ref<OpponentClub[]>([]);
const loanClubsBusy = ref(false);
const loanClubsError = ref('');
const canDismiss = async () => !saving.value && !addSaving.value;
const detailTab = ref<'profile' | 'teams' | 'statistics'>('profile');
const assignments = ref<PlayerTeamAssignment[]>([]);
const assignmentsBusy = ref(false);
const assignmentsLoaded = ref(false);
const assignmentsError = ref('');
const addOpen = ref(false);
const addSeasons = ref<Season[]>([]);
const addSeason = ref('');
const addTeam = ref('');
const addBusy = ref(false);
const addSaving = ref(false);
const addError = ref('');
const addFeedback = ref('');
let detailSession = 0;
let listRequest = 0;
let assignmentRequest = 0;
function resetDetail() {
  detailSession++;
  onLoan.value = false;
  loanClubs.value = [];
  loanClubsBusy.value = false;
  loanClubsError.value = '';
  assignmentRequest++;
  addOpen.value = false;
  addSeasons.value = [];
  addSeason.value = '';
  addTeam.value = '';
  addBusy.value = false;
  addSaving.value = false;
  addError.value = '';
  addFeedback.value = '';
  detailTab.value = 'profile';
  profileError.value = '';
  profileLoading.value = false;
  profileName.value = '';
  profileEditing.value = false;
  homeClubId.value = null;
  assignments.value = [];
  assignmentsBusy.value = false;
  assignmentsLoaded.value = false;
  assignmentsError.value = '';
}
function closeDetail(updateHistory = true) {
  if (saving.value || addSaving.value) return;
  const notify = updateHistory && editorOpen.value && props.openPlayerId;
  editorOpen.value = false;
  if (notify) emit('close-profile');
  resetDetail();
}
async function loadAssignments() {
  const playerId = edited.value;
  if (!playerId || !editorOpen.value) return;
  const request = ++assignmentRequest;
  assignmentsBusy.value = true;
  assignmentsError.value = '';
  try {
    const result = await playersApi.playerTeamAssignments(playerId, props.clubId);
    if (request === assignmentRequest) {
      assignments.value = result.items;
      assignmentsLoaded.value = true;
    }
  } catch (cause) {
    if (request === assignmentRequest) assignmentsError.value = formatError(cause);
  } finally {
    if (request === assignmentRequest) assignmentsBusy.value = false;
  }
}
function selectDetailTab(tab: unknown) {
  detailTab.value = tab === 'teams' || tab === 'statistics' ? tab : 'profile';
  if (detailTab.value === 'teams' && !assignmentsLoaded.value && !assignmentsBusy.value) {
    void loadAssignments();
  }
}
const clubRole = computed(() => authProfile.value?.clubRoles.find((x) => x.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const canEditProfile = computed(() => Boolean(authProfile.value?.systemAdmin ||
  (edited.value ? authProfile.value?.clubRoles.some((role) =>
    role.clubId === homeClubId.value && role.role === 'manager') : canManage.value)));
const canChangeProfile = computed(() => canEditProfile.value && profileEditing.value && !saving.value);
function startProfileEdit() {
  if (!canEditProfile.value) return;
  selectDetailTab('profile');
  profileEditing.value = true;
}
const availableTeams = computed(() => props.teams.filter((team) =>
  team.clubId === props.clubId && !assignments.value.some((row) =>
    row.teamId === team.id && row.seasonId === addSeason.value)));
async function openAddAssignment() {
  if (!canManage.value || !edited.value || !assignmentsLoaded.value) return;
  addOpen.value = true;
  addSeason.value = '';
  addTeam.value = '';
  addError.value = '';
  addFeedback.value = '';
  const session = detailSession;
  addBusy.value = true;
  try {
    const result = await gamesApi.listSeasons(props.sportCode);
    if (session === detailSession) addSeasons.value = result.items;
  } catch (cause) {
    if (session === detailSession) addError.value = formatError(cause);
  } finally {
    if (session === detailSession) addBusy.value = false;
  }
}
async function saveAssignment() {
  const playerId = edited.value;
  const seasonId = addSeason.value;
  const teamId = addTeam.value;
  if (!canManage.value || !addOpen.value || !playerId || !seasonId || addSaving.value ||
      !availableTeams.value.some((team) => team.id === teamId)) return;
  const session = detailSession;
  addSaving.value = true;
  addError.value = '';
  try {
    const input = { playerId, teamId, seasonId, jerseyNumber: null, position: null };
    if (homeClubId.value === props.clubId) await playersApi.assignOwn(input);
    else await playersApi.requestCross(input);
    if (session !== detailSession) return;
    addOpen.value = false;
    addFeedback.value = t(homeClubId.value === props.clubId ? 'ui.rosterPlayerAdded' : 'ui.rosterRequestSent');
    emit('profile-saved');
    await loadAssignments();
  } catch (cause) {
    if (session === detailSession) addError.value = formatError(cause);
  } finally {
    if (session === detailSession) addSaving.value = false;
  }
}
const draft = reactive<PlayerDraft>({
  firstName: '', lastName: '', birthDate: null, nationality: null,
  portraitUrl: null, email: null, phone: null, biography: null, published: false,
  loanHomeClubId: null,
});
const availableLoanClubs = computed(() =>
  loanClubs.value.filter((club) => club.active || club.id === draft.loanHomeClubId));
const canSaveProfile = computed(() => canChangeProfile.value && !croppingPortrait.value &&
  Boolean(draft.firstName.trim() && draft.lastName.trim()) && (!onLoan.value || draft.loanHomeClubId !== null));
async function loadLoanClubs() {
  const session = detailSession;
  loanClubsBusy.value = true;
  loanClubsError.value = '';
  try {
    const result = await opponentsApi.list(homeClubId.value ?? props.clubId);
    if (session === detailSession) loanClubs.value = result.items;
  } catch (cause) {
    if (session === detailSession) loanClubsError.value = formatError(cause);
  } finally {
    if (session === detailSession) loanClubsBusy.value = false;
  }
}
function setOnLoan(value: boolean) {
  if (onLoan.value === value) return;
  onLoan.value = value;
  if (!value) draft.loanHomeClubId = null;
  else if (!loanClubsBusy.value) void loadLoanClubs();
}
function label(player: Player) { return player.firstName + ' ' + player.lastName; }
function formatError(cause: unknown) {
  if (cause instanceof ApiError && cause.code === 'LOAN_HOME_CLUB_NOT_FOUND') return t('ui.loanHomeClubUnavailable');
  return cause instanceof Error ? cause.message : t('ui.actionFailed');
}
function clearDraft() {
  Object.assign(draft, {
    firstName: '', lastName: '', birthDate: null, nationality: null,
    portraitUrl: null, email: null, phone: null, biography: null, published: false,
    loanHomeClubId: null,
  } satisfies PlayerDraft);
}
function openCreate() {
  if (!canManage.value) return;
  resetDetail();
  edited.value = null;
  clearDraft();
  startProfileEdit();
  editorOpen.value = true;
}
function openPlayer(player: Player) {
  resetDetail();
  edited.value = player.id;
  homeClubId.value = player.homeClubId;
  profileName.value = label(player);
  Object.assign(draft, {
    firstName: player.firstName, lastName: player.lastName, birthDate: player.birthDate,
    nationality: player.nationality, portraitUrl: player.portraitUrl,
    email: player.email, phone: player.phone, biography: player.biography,
    published: player.published,
    loanHomeClubId: player.loanHomeClubId ?? null,
  } satisfies PlayerDraft);
  if (draft.loanHomeClubId) setOnLoan(true);
  editorOpen.value = true;
}
async function load() {
  const request = ++listRequest;
  busy.value = true;
  error.value = '';
  try {
    const result = await playersApi.list(props.clubId);
    if (request === listRequest) players.value = result.items;
  } catch (cause) {
    if (request === listRequest) error.value = formatError(cause);
  } finally {
    if (request === listRequest) busy.value = false;
  }
}
watch(() => props.clubId, () => {
  closeDetail();
  players.value = [];
  if (!props.embedded) void load();
});
onMounted(() => { if (!props.embedded) void load(); });
watch(() => props.openPlayerId, async (id) => {
  if (!id) {
    if (editorOpen.value && edited.value) closeDetail(false);
    return;
  }
  resetDetail();
  clearDraft();
  edited.value = id;
  editorOpen.value = true;
  profileLoading.value = true;
  const session = detailSession;
  try {
    const player = await playersApi.get(id);
    if (session === detailSession) openPlayer(player);
  } catch (cause) {
    if (session === detailSession) profileError.value = formatError(cause);
  } finally {
    if (session === detailSession) profileLoading.value = false;
  }
}, { immediate: true });

async function makePrimary(row: PlayerTeamAssignment) {
  const playerId = edited.value;
  if (!playerId || !canManage.value || !canEditProfile.value || row.primary || saving.value || addSaving.value) return;
  const session = detailSession;
  addSaving.value = true;
  assignmentsError.value = '';
  try {
    await playersApi.setPrimary(playerId, row.seasonId, row.teamId);
    if (session !== detailSession) return;
    emit('profile-saved');
    await loadAssignments();
  } catch (cause) {
    if (session === detailSession) assignmentsError.value = formatError(cause);
  } finally {
    if (session === detailSession) addSaving.value = false;
  }
}
async function save() {
  if (!canSaveProfile.value) return;
  saving.value = true;
  profileError.value = '';
  try {
    if (edited.value) await playersApi.update(edited.value, { ...draft });
    else await playersApi.create(props.clubId, { ...draft });
    saving.value = false;
    closeDetail();
    if (props.embedded) emit('profile-saved');
    else await load();
  } catch (cause) { profileError.value = formatError(cause); }
  finally { saving.value = false; }
}
</script>
<template>
  <div>
    <template v-if="!embedded">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div v-if="canManage" class="records-toolbar team-toolbar player-list-actions">
      <IonButton @click="openCreate">{{ t('ui.playerCreate') }}</IonButton>
    </div>
    <IonSpinner v-if="busy" />
    <IonList v-else-if="players.length" class="records-list">
      <IonItem v-for="player in players" :key="player.id" button @click="emit('select-profile', player.id)">
        <PlayerAvatar slot="start" :first-name="player.firstName" :last-name="player.lastName" :portrait-url="player.portraitUrl" />
        <IonLabel>
          <h2>{{ label(player) }}</h2>
          <p>{{ player.published ? t('ui.publicVisible') : t('ui.private') }}</p>
        </IonLabel>
        <IonChip v-if="player.ageClass" slot="end">{{ player.ageClass }}</IonChip>
      </IonItem>
    </IonList>
    <p v-else class="empty">{{ t('ui.noPlayers') }}</p>
    </template>
    <IonModal :class="{ 'fullscreen-player-profile': embedded || edited }" :is-open="editorOpen"
      :can-dismiss="canDismiss" @didDismiss.stop="closeDetail()">
      <IonHeader>
        <DetailHeader :title="edited ? profileName || t('ui.playerProfileTab') : t('ui.playerCreate')"
          :edit-label="edited && profileName && canEditProfile && (!profileEditing || detailTab !== 'profile') ? t('ui.playerEdit') : undefined"
          :disabled="saving || addSaving" @back="closeDetail()" @edit="startProfileEdit" />
      </IonHeader>
      <IonContent class="ion-padding">
        <p v-if="profileError" class="notice danger" role="alert">{{ profileError }}</p>
        <IonSpinner v-if="profileLoading" />
        <template v-else-if="!edited || homeClubId">
        <IonSegment v-if="edited" :value="detailTab" @ionChange="selectDetailTab($event.detail.value)">
          <IonSegmentButton value="profile"><IonLabel>{{ t('ui.playerProfileTab') }}</IonLabel></IonSegmentButton>
          <IonSegmentButton value="teams"><IonLabel>{{ t('ui.playerTeamsTab') }}</IonLabel></IonSegmentButton>
          <IonSegmentButton value="statistics"><IonLabel>{{ t('ui.playerStatTab') }}</IonLabel></IonSegmentButton>
        </IonSegment>
        <section v-show="detailTab === 'profile'">
        <IonList>
          <IonItem v-if="canChangeProfile || draft.portraitUrl">
            <ImageCropField :key="edited ?? 'new'" v-model:busy="croppingPortrait" kind="portrait"
              :value="draft.portraitUrl" :readonly="!profileEditing" :disabled="!canChangeProfile"
              @change="draft.portraitUrl = $event" />
          </IonItem>
          <IonItem v-if="profileEditing && !draft.portraitUrl?.startsWith('data:')">
            <IonInput :readonly="!canChangeProfile || croppingPortrait" :label="t('ui.imageUrl')" type="url"
              label-placement="stacked" :value="draft.portraitUrl"
              @ionInput="draft.portraitUrl = String($event.detail.value ?? '') || null" />
          </IonItem>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.firstName')" label-placement="stacked" :value="draft.firstName"
            @ionInput="draft.firstName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.lastName')" label-placement="stacked" :value="draft.lastName"
            @ionInput="draft.lastName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonToggle :disabled="!canChangeProfile" :checked="onLoan"
            @ionChange="setOnLoan(Boolean($event.detail.checked))">{{ t('ui.loanPlayer') }}</IonToggle></IonItem>
          <template v-if="onLoan">
            <IonItem>
              <IonSelect :disabled="!canChangeProfile || loanClubsBusy || !availableLoanClubs.length"
                :label="t('ui.loanHomeClub')" label-placement="stacked" :value="draft.loanHomeClubId"
                @ionChange="draft.loanHomeClubId = $event.detail.value ?? null">
                <IonSelectOption v-for="club in availableLoanClubs" :key="club.id" :value="club.id">
                  {{ club.name }}
                </IonSelectOption>
              </IonSelect>
              <IonSpinner v-if="loanClubsBusy" slot="end" name="crescent" />
            </IonItem>
            <p v-if="loanClubsError" class="notice danger" role="alert">{{ loanClubsError }}</p>
            <p v-else-if="!loanClubsBusy && !availableLoanClubs.length" class="empty">{{ t('ui.noLoanHomeClubs') }}</p>
          </template>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.birthDatePrivate')" type="date" label-placement="stacked"
            :value="draft.birthDate" @ionInput="draft.birthDate = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.nationalityPrivate')" label-placement="stacked"
            :value="draft.nationality" @ionInput="draft.nationality = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.emailPrivate')" type="email" label-placement="stacked"
            :value="draft.email" @ionInput="draft.email = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canChangeProfile" :label="t('ui.phonePrivate')" label-placement="stacked"
            :value="draft.phone" @ionInput="draft.phone = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonTextarea :readonly="!canChangeProfile" :label="t('ui.publicDescription')" label-placement="stacked"
            :value="draft.biography" @ionInput="draft.biography = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonToggle :disabled="!canChangeProfile" :checked="draft.published"
            @ionChange="draft.published = Boolean($event.detail.checked)">
            {{ t('ui.publicShow') }}
          </IonToggle></IonItem>
        </IonList>
        <IonButton v-if="canEditProfile && profileEditing" expand="block" :disabled="!canSaveProfile"
          @click="save">{{ saving ? t('ui.saving') : t('ui.playerSave') }}</IonButton>
        </section>
        <PlayerStatistics v-if="edited && detailTab === 'statistics'" :key="clubId + ':' + edited"
          :player-id="edited" :club-id="clubId" :sport-code="sportCode" />
        <section v-if="edited && detailTab === 'teams'" :aria-busy="assignmentsBusy">
          <div class="records-toolbar team-toolbar">
            <p>{{ t('ui.visiblePlayerTeams') }}</p>
            <IonButton v-if="canManage && !addOpen" fill="clear" :disabled="!assignmentsLoaded || assignmentsBusy"
              :aria-label="t('ui.addPlayerTeam')" @click="openAddAssignment">
              <IonIcon slot="icon-only" :icon="addOutline" aria-hidden="true" />
            </IonButton>
          </div>
          <p v-if="addFeedback" class="notice" role="status">{{ addFeedback }}</p>
          <div v-if="addOpen" class="section-form" :aria-busy="addBusy || addSaving">
            <h3>{{ t('ui.addPlayerTeam') }}</h3>
            <p v-if="addError" class="notice danger" role="alert">{{ addError }}</p>
            <IonSpinner v-if="addBusy" />
            <IonList v-else>
              <IonItem v-if="addSeasons.length">
                <IonSelect :value="addSeason" :label="t('ui.season')" label-placement="stacked" :disabled="addSaving"
                  @ionChange="addSeason = String($event.detail.value ?? ''); addTeam = ''">
                  <IonSelectOption v-for="season in addSeasons" :key="season.id" :value="season.id">
                    {{ season.label }}
                  </IonSelectOption>
                </IonSelect>
              </IonItem>
              <p v-else-if="!addError" class="empty">{{ t('ui.noSeasons') }}</p>
              <IonItem v-if="addSeason && availableTeams.length">
                <IonSelect v-model="addTeam" :label="t('ui.team')" label-placement="stacked" :disabled="addSaving">
                  <IonSelectOption v-for="team in availableTeams" :key="team.id" :value="team.id">
                    {{ team.name }}
                  </IonSelectOption>
                </IonSelect>
              </IonItem>
              <p v-else-if="addSeason" class="empty">{{ t('ui.noAssignablePlayerTeams') }}</p>
            </IonList>
            <IonButton :disabled="addBusy || addSaving || !addTeam" @click="saveAssignment">
              {{ addSaving ? t('ui.saving') : t('ui.addPlayerTeam') }}
            </IonButton>
            <IonButton fill="clear" :disabled="addBusy || addSaving" @click="addOpen = false">
              {{ t('ui.close') }}
            </IonButton>
          </div>
          <IonSpinner v-if="assignmentsBusy" />
          <p v-else-if="assignmentsError" class="notice danger" role="alert">{{ assignmentsError }}</p>
          <IonList v-if="!assignmentsBusy && assignments.length" class="records-list">
            <IonItem v-for="row in assignments" :key="row.teamId + ':' + row.seasonId"
              :class="{ 'past-assignment': row.past }">
              <IonLabel>
                <h2>{{ row.teamName }}</h2>
                <p>{{ row.seasonLabel }}</p>
              </IonLabel>
              <IonBadge v-if="row.primary" slot="end" :color="row.past ? 'medium' : 'primary'">
                {{ t('ui.primaryPlayerTeam') }}
              </IonBadge>
              <IonButton v-else-if="canManage && canEditProfile && !row.past" slot="end" fill="clear" :disabled="addSaving"
                @click="makePrimary(row)">{{ t('ui.primaryPlayerTeam') }}</IonButton>
            </IonItem>
          </IonList>
          <p v-else-if="!assignmentsBusy && !assignmentsError && assignmentsLoaded" class="empty">{{ t('ui.noPlayerTeams') }}</p>
        </section>
        </template>
      </IonContent>
    </IonModal>
  </div>
</template>

<style scoped>
.fullscreen-player-profile {
  --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0;
}
.past-assignment {
  --background: var(--ion-color-light, #f3f4f6);
}
.past-assignment h2,
.past-assignment p {
  color: var(--ion-color-medium-shade, #555f69);
}
</style>
