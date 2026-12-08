<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardHeader, IonCardTitle, IonCardContent,
  IonInput, IonItem, IonList, IonModal, IonContent, IonHeader,
  IonToolbar, IonTitle, IonButtons, IonToggle, IonLabel,
  IonSpinner, IonTextarea, IonSegment, IonSegmentButton, IonSelect, IonSelectOption,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import { playersApi, type Player, type PlayerDraft, type PlayerTeamAssignment } from '../services/playersApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{ clubId: string }>();
const players = ref<Player[]>([]);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const editorOpen = ref(false);
const edited = ref<string | null>(null);
const detailTab = ref<'profile' | 'teams'>('profile');
const assignments = ref<PlayerTeamAssignment[]>([]);
const assignmentsBusy = ref(false);
const assignmentsLoaded = ref(false);
const assignmentsError = ref('');
const filterSeason = ref('');
const filterTeam = ref('');
let listRequest = 0;
let assignmentRequest = 0;
const seasonOptions = computed(() => [...new Map(
  assignments.value.map((row) => [row.seasonId, row.seasonLabel]),
)]);
const teamOptions = computed(() => [...new Map(
  assignments.value.map((row) => [row.teamId, row.teamName]),
)].sort((a, b) => a[1].localeCompare(b[1])));
const filteredAssignments = computed(() => assignments.value.filter((row) =>
  (!filterSeason.value || row.seasonId === filterSeason.value) &&
  (!filterTeam.value || row.teamId === filterTeam.value)));
function resetDetail() {
  assignmentRequest++;
  detailTab.value = 'profile';
  assignments.value = [];
  assignmentsBusy.value = false;
  assignmentsLoaded.value = false;
  assignmentsError.value = '';
  filterSeason.value = '';
  filterTeam.value = '';
}
function closeDetail() {
  editorOpen.value = false;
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
  detailTab.value = tab === 'teams' ? 'teams' : 'profile';
  if (detailTab.value === 'teams' && !assignmentsLoaded.value && !assignmentsBusy.value) {
    void loadAssignments();
  }
}
const clubRole = computed(() => authProfile.value?.clubRoles.find((x) => x.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const draft = reactive<PlayerDraft>({
  firstName: '', lastName: '', birthDate: null, nationality: null,
  portraitUrl: null, email: null, phone: null, biography: null, published: false,
});
function label(player: Player) { return player.firstName + ' ' + player.lastName; }
function formatError(cause: unknown) {
  return cause instanceof Error ? cause.message : t('ui.actionFailed');
}
function clearDraft() {
  Object.assign(draft, {
    firstName: '', lastName: '', birthDate: null, nationality: null,
    portraitUrl: null, email: null, phone: null, biography: null, published: false,
  } satisfies PlayerDraft);
}
function openCreate() {
  if (!canManage.value) return;
  resetDetail();
  edited.value = null;
  clearDraft();
  editorOpen.value = true;
}
function openPlayer(player: Player) {
  resetDetail();
  edited.value = player.id;
  Object.assign(draft, {
    firstName: player.firstName, lastName: player.lastName, birthDate: player.birthDate,
    nationality: player.nationality, portraitUrl: player.portraitUrl,
    email: player.email, phone: player.phone, biography: player.biography,
    published: player.published,
  } satisfies PlayerDraft);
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
  void load();
});
onMounted(() => void load());

async function save() {
  if (!canManage.value || !draft.firstName.trim() || !draft.lastName.trim() || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (edited.value) await playersApi.update(edited.value, { ...draft });
    else await playersApi.create(props.clubId, { ...draft });
    closeDetail();
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
</script>
<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div v-if="canManage" class="records-toolbar team-toolbar player-list-actions">
      <IonButton @click="openCreate">{{ t('ui.playerCreate') }}</IonButton>
    </div>
    <IonSpinner v-if="busy" />
    <IonList v-else-if="players.length" class="records-list">
      <IonItem v-for="player in players" :key="player.id" button @click="openPlayer(player)">
        <IonLabel>
          <h2>{{ label(player) }}</h2>
          <p>{{ player.published ? t('ui.publicVisible') : t('ui.private') }}</p>
        </IonLabel>
      </IonItem>
    </IonList>
    <p v-else class="empty">{{ t('ui.noPlayers') }}</p>
    <IonModal :is-open="editorOpen" @didDismiss="closeDetail">
      <IonHeader><IonToolbar>
        <IonTitle>{{ edited ? draft.firstName + ' ' + draft.lastName : t('ui.playerCreate') }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="closeDetail">{{ t('ui.close') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <IonSegment v-if="edited" :value="detailTab" @ionChange="selectDetailTab($event.detail.value)">
          <IonSegmentButton value="profile"><IonLabel>{{ t('ui.playerProfileTab') }}</IonLabel></IonSegmentButton>
          <IonSegmentButton value="teams"><IonLabel>{{ t('ui.playerTeamsTab') }}</IonLabel></IonSegmentButton>
        </IonSegment>
        <section v-show="detailTab === 'profile'">
        <IonList>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.firstName')" label-placement="stacked" :value="draft.firstName"
            @ionInput="draft.firstName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.lastName')" label-placement="stacked" :value="draft.lastName"
            @ionInput="draft.lastName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.birthDatePrivate')" type="date" label-placement="stacked"
            :value="draft.birthDate" @ionInput="draft.birthDate = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.nationalityPrivate')" label-placement="stacked"
            :value="draft.nationality" @ionInput="draft.nationality = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.emailPrivate')" type="email" label-placement="stacked"
            :value="draft.email" @ionInput="draft.email = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.phonePrivate')" label-placement="stacked"
            :value="draft.phone" @ionInput="draft.phone = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :readonly="!canManage" :label="t('ui.imageUrl')" type="url" label-placement="stacked"
            :value="draft.portraitUrl" @ionInput="draft.portraitUrl = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonTextarea :readonly="!canManage" :label="t('ui.publicDescription')" label-placement="stacked"
            :value="draft.biography" @ionInput="draft.biography = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonToggle :disabled="!canManage" :checked="draft.published"
            @ionChange="draft.published = Boolean($event.detail.checked)">
            {{ t('ui.publicShow') }}
          </IonToggle></IonItem>
        </IonList>
        <IonButton v-if="canManage" expand="block" :disabled="saving || !draft.firstName || !draft.lastName"
          @click="save">{{ saving ? t('ui.saving') : t('ui.playerSave') }}</IonButton>
        </section>
        <section v-if="edited && detailTab === 'teams'" :aria-busy="assignmentsBusy">
          <p>{{ t('ui.visiblePlayerTeams') }}</p>
          <IonList v-if="assignments.length">
            <IonItem>
              <IonSelect v-model="filterSeason" :label="t('ui.season')">
                <IonSelectOption value="">{{ t('ui.allSeasons') }}</IonSelectOption>
                <IonSelectOption v-for="[id, name] in seasonOptions" :key="id" :value="id">{{ name }}</IonSelectOption>
              </IonSelect>
            </IonItem>
            <IonItem>
              <IonSelect v-model="filterTeam" :label="t('ui.team')">
                <IonSelectOption value="">{{ t('ui.allPlayerTeams') }}</IonSelectOption>
                <IonSelectOption v-for="[id, name] in teamOptions" :key="id" :value="id">{{ name }}</IonSelectOption>
              </IonSelect>
            </IonItem>
          </IonList>
          <IonSpinner v-if="assignmentsBusy" />
          <p v-else-if="assignmentsError" class="notice danger" role="alert">{{ assignmentsError }}</p>
          <IonList v-else-if="filteredAssignments.length" class="records-list">
            <IonItem v-for="row in filteredAssignments" :key="row.teamId + ':' + row.seasonId">
              <IonLabel>
                <h2>{{ row.teamName }}</h2>
                <p>{{ row.seasonLabel }}<template v-if="row.primary"> · {{ t('ui.primary') }}</template></p>
              </IonLabel>
            </IonItem>
          </IonList>
          <p v-else-if="assignmentsLoaded" class="empty">{{ t('ui.noPlayerTeamHistory') }}</p>
        </section>
      </IonContent>
    </IonModal>
  </div>
</template>
