<script setup lang="ts">
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import { onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { federationsApi, type CutoffBasis, type Federation, type FederationDraft } from '../services/federationsApi.js';

const props = defineProps<{ sportTypeId: string }>();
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
  try { federations.value = (await federationsApi.list(props.sportTypeId)).items; }
  catch (cause) { error.value = message(cause); }
  finally { busy.value = false; }
}
function edit(federation?: Federation) {
  editingId.value = federation?.id ?? null;
  Object.assign(draft, {
    code: federation?.code ?? '', name: federation?.name ?? '',
    day: federation?.day ?? 31, month: federation?.month ?? 12, yearBasis: federation?.yearBasis ?? 'season_start',
  });
  error.value = '';
  editing.value = true;
}
async function save() {
  if (saving.value || !draft.name.trim() || !draft.code.trim()) return;
  saving.value = true;
  error.value = '';
  try {
    if (editingId.value) await federationsApi.update(editingId.value, { ...draft });
    else await federationsApi.create(props.sportTypeId, { ...draft });
    editing.value = false;
    await load();
  } catch (cause) { error.value = message(cause); }
  finally { saving.value = false; }
}
onMounted(() => void load());
</script>
<template>
  <div>
    <p>{{ t('ui.federationCutoffHint') }}</p>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonButton v-if="!editing" :disabled="busy" @click="edit()">{{ t('ui.addFederation') }}</IonButton>
    <IonSpinner v-if="busy" />
    <IonList v-else class="records-list">
      <IonItem v-for="federation in federations" :key="federation.id" button @click="edit(federation)">
        <IonLabel>
          <h2>{{ federation.name }}</h2>
          <p>{{ federation.code }} ·
          {{ federation.day && federation.month ? federation.day + '.' + federation.month + '.' : t('ui.noFederationCutoff') }}</p>
        </IonLabel>
      </IonItem>
    </IonList>
    <div v-if="editing" class="section-form">
      <IonList>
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
      <IonButton :disabled="saving || !draft.code.trim() || !draft.name.trim()" @click="save">{{ t('ui.save') }}</IonButton>
      <IonButton fill="clear" :disabled="saving" @click="editing = false">{{ t('ui.close') }}</IonButton>
    </div>
  </div>
</template>
