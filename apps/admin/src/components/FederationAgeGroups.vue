<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel,
  IonList, IonModal, IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToolbar } from '@ionic/vue';
import { addOutline, arrowBackOutline } from 'ionicons/icons';
import { catalogApi, type AgeGroup, type AgeGroupDraft } from '../services/catalogApi.js';

const props = defineProps<{ sportTypeId: string; federationId: string; federationName: string }>();
const { t } = useI18n({ useScope: 'global' });
const items = ref<AgeGroup[]>([]);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const opened = ref(false);
const editingId = ref<string | null>(null);
const draft = reactive<AgeGroupDraft>({ code: '', label: '', minAge: null, maxAge: null, genderCategory: 'open' });
const valid = computed(() => Boolean(draft.code.trim() && draft.label.trim()) &&
  (draft.minAge === null || Number.isInteger(draft.minAge) && draft.minAge >= 0 && draft.minAge <= 32767) &&
  (draft.maxAge === null || Number.isInteger(draft.maxAge) && draft.maxAge >= 0 && draft.maxAge <= 32767) &&
  (draft.minAge === null || draft.maxAge === null || draft.minAge <= draft.maxAge));
let request = 0;
async function load() {
  const current = ++request;
  loading.value = true;
  error.value = '';
  try {
    const result = await catalogApi.listAgeGroups(props.sportTypeId, props.federationId);
    if (current === request) items.value = result.items;
  } catch (cause) { if (current === request) error.value = cause instanceof Error ? cause.message : t('ui.actionFailed'); }
  finally { if (current === request) loading.value = false; }
}
watch(() => [props.sportTypeId, props.federationId], () => { items.value = []; opened.value = false; void load(); }, { immediate: true });
function edit(group?: AgeGroup) {
  editingId.value = group?.id ?? null;
  Object.assign(draft, { code: group?.code ?? '', label: group?.label ?? '',
    minAge: group?.minAge ?? null, maxAge: group?.maxAge ?? null, genderCategory: group?.genderCategory ?? 'open' });
  error.value = '';
  opened.value = true;
}
function age(value: unknown) { return value === '' || value == null ? null : Number(value); }
async function save() {
  if (saving.value || !valid.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (editingId.value) await catalogApi.saveAgeGroup(editingId.value, { ...draft });
    else await catalogApi.createAgeGroup(props.sportTypeId, props.federationId, { ...draft });
    opened.value = false;
    await load();
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.actionFailed'); }
  finally { saving.value = false; }
}
</script>
<template>
  <section :aria-busy="loading">
    <div class="age-groups-heading">
      <h3>{{ t('ui.ageGroups') }}</h3>
      <IonButton fill="clear" :aria-label="t('ui.ageGroupAdd')" @click="edit()"><IonIcon :icon="addOutline" slot="icon-only" /></IonButton>
    </div>
    <p v-if="error && !opened" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" />
    <IonList v-else class="records-list">
      <IonItem v-for="item in items" :key="item.id" button :detail="true" @click="edit(item)">
        <IonLabel><h2>{{ item.label }}</h2><p>{{ item.code }}</p></IonLabel>
      </IonItem>
    </IonList>
    <p v-if="!loading && !items.length">{{ t('ui.noAgeGroups') }}</p>
    <IonModal class="age-group-editor" :is-open="opened" :can-dismiss="!saving" @didDismiss="opened = false">
      <IonHeader><IonToolbar>
        <IonButtons slot="start"><IonButton :disabled="saving" :aria-label="t('ui.close')" @click="opened = false"><IonIcon :icon="arrowBackOutline" slot="icon-only" /></IonButton></IonButtons>
        <IonTitle>{{ editingId ? draft.label : t('ui.ageGroupAdd') }}</IonTitle>
        <IonButtons slot="end"><IonButton :disabled="saving || !valid" @click="save">{{ t('ui.save') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <h2>{{ federationName }}</h2>
        <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
        <form @submit.prevent="save"><IonList>
          <IonItem><IonInput :label="t('ui.ageGroupCode')" label-placement="stacked" :value="draft.code" :maxlength="100" :readonly="saving" @ionInput="draft.code = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.ageGroup')" label-placement="stacked" :value="draft.label" :maxlength="200" :readonly="saving" @ionInput="draft.label = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.minAge')" label-placement="stacked" type="number" :min="0" :max="32767" :value="draft.minAge" :readonly="saving" @ionInput="draft.minAge = age($event.detail.value)" /></IonItem>
          <IonItem><IonInput :label="t('ui.maxAge')" label-placement="stacked" type="number" :min="0" :max="32767" :value="draft.maxAge" :readonly="saving" @ionInput="draft.maxAge = age($event.detail.value)" /></IonItem>
          <IonItem><IonSelect :label="t('ui.genderCategory')" label-placement="stacked" :value="draft.genderCategory" :disabled="saving" @ionChange="draft.genderCategory = $event.detail.value">
            <IonSelectOption value="open">{{ t('ui.genderOpen') }}</IonSelectOption>
            <IonSelectOption value="mixed">{{ t('ui.genderMixed') }}</IonSelectOption>
            <IonSelectOption value="female">{{ t('ui.genderFemale') }}</IonSelectOption>
            <IonSelectOption value="male">{{ t('ui.genderMale') }}</IonSelectOption>
          </IonSelect></IonItem>
        </IonList></form>
      </IonContent>
    </IonModal>
  </section>
</template>
<style scoped>
.age-groups-heading { display: flex; align-items: center; gap: 6px; }
</style>
<style>
ion-modal.age-group-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
