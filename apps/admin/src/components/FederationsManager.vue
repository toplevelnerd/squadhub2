<script setup lang="ts">
import { IonSegment, IonSegmentButton, IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonContent, IonIcon, IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import { arrowBackOutline } from 'ionicons/icons';
import FederationCompetitions from './FederationCompetitions.vue';
import FederationAgeGroups from './FederationAgeGroups.vue';
import { nextTick, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { federationsApi, type CutoffBasis, type Federation, type FederationDraft } from '../services/federationsApi.js';

const props = defineProps<{ sportCode: string; sportTypeId: string; clubId: string; systemAdmin: boolean; canManage: boolean }>();
const tab = ref<'ages' | 'competitions'>('ages');
const { t } = useI18n({ useScope: 'global' });
const federations = ref<Federation[]>([]);
const editing = ref(false);
const editingId = ref<string | null>(null);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const draft = reactive<FederationDraft>({ code: '', name: '', day: 31, month: 12, yearBasis: 'season_start' });
function message(cause: unknown) { return cause instanceof Error ? cause.message : t('ui.actionFailed'); }
async function load() {
  busy.value = true;
  error.value = '';
  try { federations.value = (await federationsApi.list(props.sportTypeId, props.clubId)).items; }
  catch (cause) { error.value = message(cause); }
  finally { busy.value = false; }
}
function edit(federation?: Federation) {
  tab.value = 'ages';
  editingId.value = federation?.id ?? null;
  Object.assign(draft, {
    code: federation?.code ?? '', name: federation?.name ?? '',
    day: federation?.day ?? 31, month: federation?.month ?? 12, yearBasis: federation?.yearBasis ?? 'season_start',
  });
  error.value = '';
  editing.value = true;
}
const canDismiss = async () => !saving.value;
async function save() {
  if (saving.value || !draft.name.trim() || !draft.code.trim()) return;
  saving.value = true;
  error.value = '';
  try {
    if (editingId.value) await federationsApi.update(editingId.value, { ...draft });
    else await federationsApi.create(props.sportTypeId, { ...draft });
    saving.value = false;
    await nextTick();
    editing.value = false;
    void load();
  } catch (cause) { error.value = message(cause); }
  finally { saving.value = false; }
}
onMounted(() => void load());
</script>
<template>
  <div>
    <p>{{ t('ui.federationCutoffHint') }}</p>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonButton v-if="systemAdmin && !editing" :disabled="busy" @click="edit()">{{ t('ui.addFederation') }}</IonButton>
    <IonSpinner v-if="busy" />
    <IonList v-else class="records-list">
      <IonItem v-for="federation in federations" :key="federation.id" button :detail="true" @click="edit(federation)">
        <IonLabel>
          <h2>{{ federation.name }}</h2>
          <p>{{ federation.code }} ·
          {{ federation.day && federation.month ? federation.day + '.' + federation.month + '.' : t('ui.noFederationCutoff') }}</p>
        </IonLabel>
      </IonItem>
    </IonList>
    <IonModal class="federation-editor" :is-open="editing" :can-dismiss="canDismiss" @didDismiss.stop="editing = false">
      <IonHeader><IonToolbar>
        <IonButtons slot="start"><IonButton :disabled="saving" :aria-label="t('ui.federations')" @click="editing = false"><IonIcon :icon="arrowBackOutline" slot="icon-only" /></IonButton></IonButtons>
        <IonTitle>{{ editingId ? draft.name : t('ui.addFederation') }}</IonTitle>
        <IonButtons v-if="systemAdmin" slot="end"><IonButton :disabled="saving || !draft.code.trim() || !draft.name.trim()" @click="save">{{ t('ui.save') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
      <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
      <IonSegment v-if="editingId" v-model="tab">
        <IonSegmentButton value="ages"><IonLabel>{{ t('ui.ageGroups') }}</IonLabel></IonSegmentButton>
        <IonSegmentButton value="competitions"><IonLabel>{{ t('ui.competitions') }}</IonLabel></IonSegmentButton>
      </IonSegment>
      <FederationCompetitions v-if="tab === 'competitions' && editingId" :key="clubId + editingId"
        :club-id="clubId" :sport-type-id="sportTypeId" :federation-id="editingId" :system-admin="systemAdmin" :can-manage="canManage" />
      <template v-else>
      <IonList v-if="systemAdmin">
        <IonItem><IonInput :label="t('ui.federationCode')" label-placement="stacked" :value="draft.code"
          :readonly="Boolean(editingId)" @ionInput="draft.code = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.federationName')" label-placement="stacked" :value="draft.name"
          @ionInput="draft.name = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.cutoffDay')" type="number" :min="1" :max="31" label-placement="stacked"
          :value="draft.day" @ionInput="draft.day = Number($event.detail.value)" /></IonItem>
        <IonItem><IonInput :label="t('ui.cutoffMonth')" type="number" :min="1" :max="12" label-placement="stacked"
          :value="draft.month" @ionInput="draft.month = Number($event.detail.value)" /></IonItem>
        <IonItem>
          <IonSelect :label="t('ui.cutoffBasis')" label-placement="stacked" :value="draft.yearBasis"
            @ionChange="draft.yearBasis = $event.detail.value as CutoffBasis">
            <IonSelectOption value="season_start">{{ t('ui.cutoffStartYear') }}</IonSelectOption>
            <IonSelectOption value="season_end">{{ t('ui.cutoffEndYear') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
      </IonList>
      <FederationAgeGroups :sport-code="sportCode" :read-only="!systemAdmin" v-if="editingId" :sport-type-id="sportTypeId" :federation-id="editingId" :federation-name="draft.name" />
      </template>
      </IonContent>
    </IonModal>
  </div>
</template>
<style>
ion-modal.federation-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
