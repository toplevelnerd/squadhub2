<script setup lang="ts">
import {
  IonButton, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel,
  IonList, IonModal, IonNote, IonSelect, IonSelectOption, IonToggle,
} from '@ionic/vue';
import { addOutline, checkmarkOutline, closeOutline } from 'ionicons/icons';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AgeGroup } from '../services/catalogApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';
import TeamPhoto from './TeamPhoto.vue';
import ClubListLogo from './ClubListLogo.vue';
import DetailHeader from './DetailHeader.vue';
import ImageCropField from './ImageCropField.vue';

const { t } = useI18n({ useScope: 'global' });
const props = defineProps<{
  clubId: string; items: OpponentClub[]; canManage: boolean; opponentId: string;
  teamId: string | null; ageGroups: AgeGroup[]; ageGroupsError: string;
}>();
const emit = defineEmits<{ changed: []; 'select-opponent': [id: string]; 'select-team': [id: string | null] }>();
const club = computed(() => props.items.find((item) => item.id === props.opponentId));
const team = computed(() => club.value?.teams.find((item) => item.id === props.teamId));
const newClub = computed(() => props.teamId === 'new-club');
const newTeam = computed(() => props.teamId === 'new');
const editorOpen = computed(() => Boolean(newClub.value || (club.value && (newTeam.value || team.value))));
const editClub = ref(false);
const editTeam = ref(false);
const clubName = ref('');
const clubLogo = ref<string | null>(null);
const editorLogo = ref<string | null>(null);
const croppingClubLogo = ref(false);
const croppingEditorLogo = ref(false);
const clubInput = ref<{ $el: { setFocus(): Promise<void> } } | null>(null);
const name = ref('');
const ageGroupId = ref('');
const federationId = ref('');
const federationOptions = computed(() => [...new Map(props.ageGroups.filter((g) => g.federationId && (g.isActive || g.id === team.value?.ageGroupId))
  .map((g) => [g.federationId!, { id: g.federationId!, name: g.federationName ?? g.federationId! }])).values()]);
const selectableGroups = computed(() => props.ageGroups.filter((g) =>
  (g.federationId && g.federationId === federationId.value && (g.isActive || g.id === team.value?.ageGroupId)) || (!federationId.value && g.id === team.value?.ageGroupId)));
const validClassification = computed(() => newClub.value || Boolean(ageGroupId.value) || (!newTeam.value && !team.value?.ageGroupId));
function chooseFederation(id: string) { federationId.value = id; ageGroupId.value = ''; }
const active = ref(true);
const busy = ref(false);
const error = ref('');
const editorTitle = computed(() => newClub.value ? t('ui.opponentAdd')
  : newTeam.value ? t('ui.opponentTeamAdd') : team.value?.name ?? t('ui.team'));
const canChangeTeam = computed(() => props.canManage && (newClub.value || newTeam.value || editTeam.value));

watch(() => props.ageGroups, () => { federationId.value = props.ageGroups.find((g) => g.id === ageGroupId.value)?.federationId ?? ''; });
watch(() => [props.clubId, props.opponentId], () => { editClub.value = false; error.value = ''; });
watch(() => [props.teamId, team.value?.id] as const, () => {
  editTeam.value = false;
  name.value = team.value?.name ?? '';
  editorLogo.value = team.value?.logoUrl ?? null;
  ageGroupId.value = team.value?.ageGroupId ?? '';
  federationId.value = props.ageGroups.find((g) => g.id === ageGroupId.value)?.federationId ?? '';
  active.value = team.value?.active ?? true;
  error.value = '';
}, { immediate: true });

async function beginClubEdit() {
  if (!props.canManage || busy.value || !club.value) return;
  clubName.value = club.value.name;
  clubLogo.value = club.value.logoUrl;
  editClub.value = true;
  error.value = '';
  await nextTick();
  await clubInput.value?.$el.setFocus();
}
async function saveClub(archived = false) {
  const record = club.value;
  if (!props.canManage || !record || busy.value || croppingClubLogo.value || !clubName.value.trim()) return;
  busy.value = true;
  error.value = '';
  try {
    await opponentsApi.updateClub(props.clubId, record.id, clubName.value.trim(), archived ? !record.active : record.active,
      clubLogo.value);
    editClub.value = false;
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.opponentsSaveFailed'); }
  finally { busy.value = false; }
}
function closeEditor() {
  if (!busy.value && props.teamId !== null) emit('select-team', null);
}
async function saveEditor() {
  const owner = club.value;
  if (!canChangeTeam.value || busy.value || croppingEditorLogo.value || !validClassification.value || !name.value.trim() || (!newClub.value && !owner)) return;
  busy.value = true;
  error.value = '';
  try {
    if (newClub.value) await opponentsApi.createClub(props.clubId, name.value.trim(), editorLogo.value);
    else if (owner && team.value) await opponentsApi.updateTeam(
      props.clubId, owner.id, team.value.id, name.value.trim(), active.value, ageGroupId.value || null, editorLogo.value,
    );
    else if (owner) await opponentsApi.createTeam(props.clubId, owner.id, name.value.trim(),
      ageGroupId.value || null, editorLogo.value);
    busy.value = false;
    emit('select-team', null);
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.opponentsSaveFailed'); }
  finally { busy.value = false; }
}
</script>

<template>
  <section>
    <Teleport v-if="opponentId" to="#workspace-header">
      <DetailHeader :title="club?.name ?? t('ui.clubsTeams')"
        :edit-label="club && canManage && !editClub ? t('ui.clubEdit') : undefined"
        :disabled="busy" @back="emit('select-opponent', '')" @edit="beginClubEdit" />
    </Teleport>
    <template v-if="club">
      <div v-if="editClub" class="opponent-title-row">
        <IonInput ref="clubInput" class="opponent-name-input" :aria-label="t('ui.clubName')"
          :value="clubName" :maxlength="200" :readonly="busy" @ionInput="clubName = String($event.detail.value ?? '')"
          @keydown.enter.prevent="saveClub()" @keydown.esc.prevent="editClub = false" />
        <IonButton fill="clear" :aria-label="t('ui.save')" :disabled="busy || croppingClubLogo || !clubName.trim()" @click="saveClub()">
          <IonIcon :icon="checkmarkOutline" slot="icon-only" />
        </IonButton>
        <IonButton fill="clear" :aria-label="t('ui.cancel')" :disabled="busy" @click="editClub = false">
          <IonIcon :icon="closeOutline" slot="icon-only" />
        </IonButton>
      </div>
      <ImageCropField v-if="editClub || club.logoUrl" :key="club.id + ':' + editClub" v-model:busy="croppingClubLogo"
        kind="logo" profile-logo :value="editClub ? clubLogo : club.logoUrl" :readonly="!editClub" :disabled="busy"
        @change="clubLogo = $event" />
      <IonButton v-if="editClub" fill="clear" size="small" :disabled="busy || croppingClubLogo" @click="saveClub(true)">
        {{ t(club.active ? 'ui.opponentArchive' : 'ui.opponentRestore') }}
      </IonButton>
      <IonNote v-if="!club.active">{{ t('ui.opponentInactive') }}</IonNote>
      <div class="opponent-section-heading">
        <h3>{{ t('ui.teams') }}</h3>
        <IonButton v-if="editClub && canManage && club.active" fill="clear" :disabled="busy" :aria-label="t('ui.opponentTeamAdd')"
          @click="emit('select-team', 'new')">
          <IonIcon :icon="addOutline" slot="icon-only" />
        </IonButton>
      </div>
      <IonList v-if="club.teams.length" class="records-list">
        <IonItem v-for="item in club.teams" :key="item.id" button :detail="true" @click="emit('select-team', item.id)">
          <img v-if="item.logoUrl" slot="start" class="opponent-list-logo" :src="item.logoUrl" alt="" />
          <IonLabel><h2>{{ item.name }}</h2><p v-if="item.ageGroupLabel">{{ item.ageGroupLabel }} · {{ item.federationName || t('ui.ageGroupUnassigned') }}</p></IonLabel>
          <IonNote v-if="!item.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
        </IonItem>
      </IonList>
      <p v-else class="empty">{{ t('ui.noTeams') }}</p>
    </template>
    <template v-else>
      <IonButton v-if="canManage" fill="clear" :aria-label="t('ui.opponentAdd')" @click="emit('select-team', 'new-club')">
        <IonIcon :icon="addOutline" slot="icon-only" />
      </IonButton>
      <p v-if="!items.length" class="empty">{{ t('ui.noOpponents') }}</p>
      <IonList v-else class="records-list">
        <IonItem v-for="item in items" :key="item.id" button :detail="true" @click="emit('select-opponent', item.id)">
          <ClubListLogo slot="start" :name="item.name" :logo-url="item.logoUrl" />
          <IonLabel>{{ item.name }}</IonLabel>
          <IonNote v-if="!item.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
        </IonItem>
      </IonList>
    </template>
    <p v-if="error && !editorOpen" class="notice danger" role="alert">{{ error }}</p>

    <IonModal class="opponent-fullscreen-editor" :is-open="editorOpen" :can-dismiss="!busy"
      @didDismiss="closeEditor">
      <IonHeader>
        <DetailHeader :title="editorTitle" :edit-label="team && canManage && !editTeam ? t('ui.teamEdit') : undefined"
          :disabled="busy" @back="closeEditor" @edit="editTeam = true">
          <template v-if="canChangeTeam" #actions>
            <IonButton :disabled="busy || croppingEditorLogo || !name.trim() || !validClassification" @click="saveEditor">{{ t('ui.save') }}</IonButton>
          </template>
        </DetailHeader>
      </IonHeader>
      <IonContent class="ion-padding">
        <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
        <TeamPhoto v-if="team" :key="team.id" :club-id="clubId" :team-id="team.id" opponent :editable="canManage" />
        <form @submit.prevent="saveEditor">
          <ImageCropField v-if="canChangeTeam || team?.logoUrl || club?.logoUrl" :key="teamId ?? ''"
            v-model:busy="croppingEditorLogo" kind="logo" profile-logo
            :value="canChangeTeam ? editorLogo : team?.logoUrl ?? null" :fallback-url="newClub ? null : club?.logoUrl"
            :readonly="!canChangeTeam" :disabled="busy" @change="editorLogo = $event" />
          <h2 v-if="!newClub && club" class="opponent-team-club-name">{{ club.name }}</h2>
          <p v-if="!newClub && !federationId" class="helper">{{ t('ui.federationPending') }}</p>
          <IonList>
            <IonItem v-if="!newClub">
              <IonSelect :label="t('ui.federation')" label-placement="stacked" :value="federationId"
                :disabled="!canChangeTeam || busy || Boolean(team?.federationId)" @ionChange="chooseFederation(String($event.detail.value ?? ''))">
                <IonSelectOption v-for="f in federationOptions" :key="f.id" :value="f.id">{{ f.name }}</IonSelectOption>
              </IonSelect>
            </IonItem>
            <IonItem>
              <IonInput :label="t(newClub ? 'ui.clubName' : 'ui.teamName')" label-placement="stacked"
                :value="name" :maxlength="200" :readonly="!canChangeTeam || busy" @ionInput="name = String($event.detail.value ?? '')" />
            </IonItem>
            <IonItem v-if="!newClub">
              <IonSelect :label="t('ui.ageGroup')" label-placement="stacked" :value="ageGroupId" interface="alert"
                :disabled="!canChangeTeam || busy || Boolean(ageGroupsError)" @ionChange="ageGroupId = String($event.detail.value ?? '')">
                <IonSelectOption v-for="group in selectableGroups" :key="group.id" :value="group.id">{{ group.label }}</IonSelectOption>
              </IonSelect>
            </IonItem>
            <IonItem v-if="team">
              <IonToggle :checked="active" :disabled="!canChangeTeam || busy" @ionChange="active = $event.detail.checked">
                {{ t('ui.opponentActive') }}
              </IonToggle>
            </IonItem>
          </IonList>
          <p v-if="!newClub && ageGroupsError" class="notice danger" role="alert">{{ ageGroupsError }}</p>
        </form>
      </IonContent>
    </IonModal>
  </section>
</template>

<style scoped>
.opponent-title-row, .opponent-section-heading { display: flex; align-items: center; gap: 6px; }
.opponent-list-logo { width: 2rem; height: 2rem; object-fit: contain; }
.opponent-section-heading h3 { margin: 16px 0; }
.opponent-name-input { flex: 1; min-width: 0; font-size: 1.5rem; font-weight: 700; --padding-start: 0; --padding-end: 0; --background: transparent; }
</style>
<style>
ion-modal.opponent-fullscreen-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
