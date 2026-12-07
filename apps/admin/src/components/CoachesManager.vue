<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonList,
  IonItem, IonInput, IonSelect, IonSelectOption, IonToggle, IonTextarea,
  IonModal, IonContent, IonHeader, IonToolbar, IonTitle, IonButtons, IonSpinner,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import type { TeamRecord } from '../services/catalogApi.js';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { coachesApi, type Coach, type CoachDraft, type CoachTeamRole } from '../services/coachesApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{ clubId: string; sportCode: string; teams: TeamRecord[] }>();
const coaches = ref<Coach[]>([]);
const seasons = ref<Season[]>([]);
const roles = ref<CoachTeamRole[]>([]);
const editing = ref<string | null>(null);
const isOpen = ref(false);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const roleTeamId = ref('');
const roleSeasonId = ref('');
const roleName = ref('Head Coach');
const clubRole = computed(() =>
  authProfile.value?.clubRoles.find((r) => r.clubId === props.clubId)?.role);
const canEdit = computed(() =>
  authProfile.value?.systemAdmin || clubRole.value === 'manager');
const draft = reactive<CoachDraft>({
  firstName: '', lastName: '', portraitUrl: null, email: null, phone: null,
  biography: null, published: false,
});
function emptyDraft() {
  Object.assign(draft, { firstName: '', lastName: '', portraitUrl: null,
    email: null, phone: null, biography: null, published: false } satisfies CoachDraft);
}
function openNew() {
  if (!canEdit.value) return;
  editing.value = null;
  roles.value = [];
  emptyDraft();
  isOpen.value = true;
}
async function openExisting(coach: Coach) {
  if (!canEdit.value) return;
  Object.assign(draft, {
    firstName: coach.firstName, lastName: coach.lastName,
    portraitUrl: coach.portraitUrl, email: coach.email, phone: coach.phone,
    biography: coach.biography, published: coach.published,
  } satisfies CoachDraft);
  editing.value = coach.id;
  roleTeamId.value = props.teams[0]?.id ?? '';
  roleSeasonId.value = seasons.value[0]?.id ?? '';
  try {
    roles.value = (await coachesApi.roles(coach.id)).items;
    isOpen.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.coachRolesLoadFailed');
  }
}
async function load() {
  busy.value = true;
  error.value = '';
  try {
    const [co, se] = await Promise.all([
      coachesApi.list(props.clubId),
      gamesApi.listSeasons(props.sportCode),
    ]);
    coaches.value = co.items;
    seasons.value = se.items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('ui.coachesLoadFailed');
  } finally { busy.value = false; }
}
watch(() => [props.clubId, props.sportCode], () => void load());
onMounted(() => void load());

async function save() {
  if (!canEdit.value || !draft.firstName || !draft.lastName || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (editing.value) await coachesApi.update(editing.value, { ...draft });
    else await coachesApi.create(props.clubId, { ...draft });
    isOpen.value = false;
    await load();
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.saveFailed'); }
  finally { saving.value = false; }
}
async function addRole() {
  if (!editing.value || !roleTeamId.value || !roleSeasonId.value ||
    !roleName.value.trim() || saving.value) return;
  saving.value = true;
  try {
    await coachesApi.addRole(editing.value, roleTeamId.value, roleSeasonId.value,
      roleName.value.trim());
    roles.value = (await coachesApi.roles(editing.value)).items;
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.roleAssignFailed'); }
  finally { saving.value = false; }
}
async function removeRole(role: CoachTeamRole) {
  if (!editing.value || saving.value) return;
  saving.value = true;
  try {
    await coachesApi.removeRole(editing.value, role.teamId, role.seasonId, role.role);
    roles.value = (await coachesApi.roles(editing.value)).items;
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.roleRemoveFailed'); }
  finally { saving.value = false; }
}
</script>
<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div class="toolbar">
      <IonButton v-if="canEdit" @click="openNew">{{ t('ui.coachAdd') }}</IonButton>
      <IonButton fill="clear" @click="load">{{ t('ui.refresh') }}</IonButton>
    </div>
    <IonSpinner v-if="busy" />
    <IonCard v-for="coach in coaches" :key="coach.id">
      <IonCardHeader>
        <IonCardTitle>{{ coach.firstName }} {{ coach.lastName }}</IonCardTitle>
      </IonCardHeader>
      <IonCardContent>
        <p>{{ coach.published ? t('ui.publicVisible') : t('ui.private') }}</p>
        <p v-if="coach.email">{{ coach.email }}</p>
        <p v-if="coach.phone">{{ coach.phone }}</p>
        <IonButton v-if="canEdit" size="small" fill="outline" @click="openExisting(coach)">
          Profil und Teamrollen
        </IonButton>
      </IonCardContent>
    </IonCard>
    <p v-if="!busy && !coaches.length">{{ t('ui.noCoaches') }}</p>

    <IonModal :is-open="isOpen" @didDismiss="isOpen = false">
      <IonHeader><IonToolbar>
        <IonTitle>{{ editing ? t('ui.coachEdit') : t('ui.coachAdd') }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="isOpen = false">{{ t('ui.close') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <IonList>
          <IonItem><IonInput :label="t('ui.firstName')" label-placement="stacked" :value="draft.firstName"
            @ionInput="draft.firstName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.lastName')" label-placement="stacked" :value="draft.lastName"
            @ionInput="draft.lastName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.imageUrl')" label-placement="stacked" type="url"
            :value="draft.portraitUrl"
            @ionInput="draft.portraitUrl = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.emailPrivate')" label-placement="stacked" type="email"
            :value="draft.email"
            @ionInput="draft.email = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.phonePrivate')" label-placement="stacked"
            :value="draft.phone"
            @ionInput="draft.phone = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonTextarea :label="t('ui.publicDescription')" label-placement="stacked"
            :value="draft.biography"
            @ionInput="draft.biography = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonToggle :checked="draft.published"
            @ionChange="draft.published = Boolean($event.detail.checked)">
            {{ t('ui.publicShow') }}
          </IonToggle></IonItem>
        </IonList>
        <IonButton expand="block" :disabled="saving || !draft.firstName || !draft.lastName"
          @click="save">{{ t('ui.coachSave') }}</IonButton>

        <template v-if="editing">
          <h2>{{ t('ui.coachRolesSeason') }}</h2>
          <IonItem v-for="role in roles" :key="role.teamId + role.seasonId + role.role">
            <div>
              <strong>{{ role.role }}</strong>
              <p>{{ role.teamName }} · {{ seasons.find((s) => s.id === role.seasonId)?.label }}</p>
            </div>
            <IonButton slot="end" fill="clear" color="danger" size="small"
              :disabled="saving" @click="removeRole(role)">{{ t('ui.remove') }}</IonButton>
          </IonItem>
          <IonItem>
            <IonSelect :label="t('ui.team')" label-placement="stacked" :value="roleTeamId"
              @ionChange="roleTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">
                {{ team.name }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonSelect :label="t('ui.season')" label-placement="stacked" :value="roleSeasonId"
              @ionChange="roleSeasonId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
                {{ season.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem><IonInput :label="t('ui.role')" label-placement="stacked"
            placeholder="Head Coach, Assistant Coach, ..." :value="roleName"
            @ionInput="roleName = String($event.detail.value ?? '')" /></IonItem>
          <IonButton :disabled="saving || !roleTeamId || !roleSeasonId || !roleName"
            fill="outline" @click="addRole">{{ t('ui.addTeamRole') }}</IonButton>
        </template>
      </IonContent>
    </IonModal>
  </div>
</template>
<style scoped>
.toolbar { display:flex; gap:12px; justify-content:flex-end; }
</style>
