<script setup lang="ts">
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel,
  IonList, IonModal, IonNote, IonSelect, IonSelectOption, IonTitle, IonToggle, IonToolbar,
} from '@ionic/vue';
import { addOutline, arrowBackOutline, checkmarkOutline, closeOutline, pencilOutline } from 'ionicons/icons';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AgeGroup } from '../services/catalogApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';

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
const clubName = ref('');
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

watch(() => props.ageGroups, () => { federationId.value = props.ageGroups.find((g) => g.id === ageGroupId.value)?.federationId ?? ''; });
watch(() => [props.clubId, props.opponentId], () => { editClub.value = false; error.value = ''; });
watch(() => props.teamId, () => {
  name.value = team.value?.name ?? '';
  ageGroupId.value = team.value?.ageGroupId ?? '';
  federationId.value = props.ageGroups.find((g) => g.id === ageGroupId.value)?.federationId ?? '';
  active.value = team.value?.active ?? true;
  error.value = '';
}, { immediate: true });

async function beginClubEdit() {
  if (!props.canManage || busy.value || !club.value) return;
  clubName.value = club.value.name;
  editClub.value = true;
  error.value = '';
  await nextTick();
  await clubInput.value?.$el.setFocus();
}
async function saveClub(archived = false) {
  const record = club.value;
  if (!props.canManage || !record || busy.value || !clubName.value.trim()) return;
  busy.value = true;
  error.value = '';
  try {
    await opponentsApi.updateClub(props.clubId, record.id, clubName.value.trim(), archived ? !record.active : record.active);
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
  if (!props.canManage || busy.value || !validClassification.value || !name.value.trim() || (!newClub.value && !owner)) return;
  busy.value = true;
  error.value = '';
  try {
    if (newClub.value) await opponentsApi.createClub(props.clubId, name.value.trim());
    else if (owner && team.value) await opponentsApi.updateTeam(
      props.clubId, owner.id, team.value.id, name.value.trim(), active.value, ageGroupId.value || null,
    );
    else if (owner) await opponentsApi.createTeam(props.clubId, owner.id, name.value.trim(), ageGroupId.value || null);
    busy.value = false;
    emit('select-team', null);
    emit('changed');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.opponentsSaveFailed'); }
  finally { busy.value = false; }
}
</script>

<template>
  <section>
    <template v-if="club">
      <IonButton fill="clear" size="small" :disabled="busy" @click="emit('select-opponent', '')">
        <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.clubsTeams') }}
      </IonButton>
      <div class="opponent-title-row">
        <IonInput v-if="editClub" ref="clubInput" class="opponent-name-input" :aria-label="t('ui.clubName')"
          :value="clubName" :maxlength="200" :readonly="busy" @ionInput="clubName = String($event.detail.value ?? '')"
          @keydown.enter.prevent="saveClub()" @keydown.esc.prevent="editClub = false" />
        <h2 v-else>{{ club.name }}</h2>
        <template v-if="editClub">
          <IonButton fill="clear" :aria-label="t('ui.save')" :disabled="busy || !clubName.trim()" @click="saveClub()">
            <IonIcon :icon="checkmarkOutline" slot="icon-only" />
          </IonButton>
          <IonButton fill="clear" :aria-label="t('ui.cancel')" :disabled="busy" @click="editClub = false">
            <IonIcon :icon="closeOutline" slot="icon-only" />
          </IonButton>
        </template>
        <IonButton v-else-if="canManage" fill="clear" :aria-label="t('ui.editClubName')" @click="beginClubEdit">
          <IonIcon :icon="pencilOutline" slot="icon-only" />
        </IonButton>
      </div>
      <IonButton v-if="editClub" fill="clear" size="small" :disabled="busy" @click="saveClub(true)">
        {{ t(club.active ? 'ui.opponentArchive' : 'ui.opponentRestore') }}
      </IonButton>
      <IonNote v-if="!club.active">{{ t('ui.opponentInactive') }}</IonNote>
      <div class="opponent-section-heading">
        <h3>{{ t('ui.teams') }}</h3>
        <IonButton v-if="canManage && club.active" fill="clear" :aria-label="t('ui.opponentTeamAdd')"
          @click="emit('select-team', 'new')">
          <IonIcon :icon="addOutline" slot="icon-only" />
        </IonButton>
      </div>
      <IonList v-if="club.teams.length" class="records-list">
        <IonItem v-for="item in club.teams" :key="item.id" button :detail="true" @click="emit('select-team', item.id)">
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
          <IonLabel>{{ item.name }}</IonLabel>
          <IonNote v-if="!item.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
        </IonItem>
      </IonList>
    </template>
    <p v-if="error && !editorOpen" class="notice danger" role="alert">{{ error }}</p>

    <IonModal class="opponent-fullscreen-editor" :is-open="editorOpen" :can-dismiss="!busy"
      @didDismiss="closeEditor">
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton :disabled="busy" :aria-label="t(newClub ? 'ui.clubsTeams' : 'ui.backToClub')" @click="closeEditor">
              <IonIcon :icon="arrowBackOutline" slot="icon-only" />
            </IonButton>
          </IonButtons>
          <IonTitle>{{ editorTitle }}</IonTitle>
          <IonButtons v-if="canManage" slot="end">
            <IonButton :disabled="busy || !name.trim() || !validClassification" @click="saveEditor">{{ t('ui.save') }}</IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent class="ion-padding">
        <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
        <form @submit.prevent="saveEditor">
          <h2 v-if="!newClub && club" class="opponent-team-club-name">{{ club.name }}</h2>
          <p v-if="!newClub && !federationId" class="helper">{{ t('ui.federationPending') }}</p>
          <IonList>
            <IonItem v-if="!newClub">
              <IonSelect :label="t('ui.federation')" label-placement="stacked" :value="federationId"
                :disabled="!canManage || busy || Boolean(team?.federationId)" @ionChange="chooseFederation(String($event.detail.value ?? ''))">
                <IonSelectOption v-for="f in federationOptions" :key="f.id" :value="f.id">{{ f.name }}</IonSelectOption>
              </IonSelect>
            </IonItem>
            <IonItem>
              <IonInput :label="t(newClub ? 'ui.clubName' : 'ui.teamName')" label-placement="stacked"
                :value="name" :maxlength="200" :readonly="!canManage || busy" @ionInput="name = String($event.detail.value ?? '')" />
            </IonItem>
            <IonItem v-if="!newClub">
              <IonSelect :label="t('ui.ageGroup')" label-placement="stacked" :value="ageGroupId" interface="alert"
                :disabled="!canManage || busy || Boolean(ageGroupsError)" @ionChange="ageGroupId = String($event.detail.value ?? '')">
                <IonSelectOption v-for="group in selectableGroups" :key="group.id" :value="group.id">{{ group.label }}</IonSelectOption>
              </IonSelect>
            </IonItem>
            <IonItem v-if="team">
              <IonToggle :checked="active" :disabled="!canManage || busy" @ionChange="active = $event.detail.checked">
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
.opponent-title-row h2 { margin: 12px 0; font-size: 1.5rem; font-weight: 700; }
.opponent-section-heading h3 { margin: 16px 0; }
.opponent-name-input { flex: 1; min-width: 0; font-size: 1.5rem; font-weight: 700; --padding-start: 0; --padding-end: 0; --background: transparent; }
</style>
<style>
ion-modal.opponent-fullscreen-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
