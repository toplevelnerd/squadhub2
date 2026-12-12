<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { IonAlert, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel,
  IonList, IonModal, IonNote, IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToolbar } from '@ionic/vue';
import { addOutline, arrowBackOutline } from 'ionicons/icons';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { ApiError, catalogApi, type AgeGroup, type AgeGroupDraft, type AgeGroupUsage } from '../services/catalogApi.js';

const props = defineProps<{ readOnly?: boolean; sportCode: string; sportTypeId: string; federationId: string; federationName: string }>();
const { t } = useI18n({ useScope: 'global' });
const seasons = ref<Season[]>([]);
const seasonId = ref('');
watch(() => props.sportCode, async (code) => {
  try { seasons.value = (await gamesApi.listSeasons(code)).items; }
  catch (cause) { listError.value = message(cause); }
}, { immediate: true });
const items = ref<AgeGroup[]>([]);
const activeItems = computed(() => items.value.filter((item) => item.isActive));
const inactiveItems = computed(() => items.value.filter((item) => !item.isActive));
const loading = ref(false);
const saving = ref(false);
const checking = ref(false);
const listError = ref('');
const error = ref('');
const opened = ref(false);
const editingId = ref<string | null>(null);
const selected = computed(() => items.value.find((item) => item.id === editingId.value));
const duplicate = computed(() => items.value.find((item) => item.id !== editingId.value && item.code === draft.code.trim()));
const usage = ref<AgeGroupUsage | null>(null);
const confirmOpen = ref(false);
const dangerAction = ref<'deactivate' | 'reactivate' | 'delete'>('deactivate');
const draft = reactive<AgeGroupDraft>({ code: '', label: '', minAge: null, maxAge: null, genderCategory: 'open' });
const valid = computed(() => Boolean(draft.code.trim() && draft.label.trim()) &&
  (draft.minAge === null || Number.isInteger(draft.minAge) && draft.minAge >= 0 && draft.minAge <= 32767) &&
  (draft.maxAge === null || Number.isInteger(draft.maxAge) && draft.maxAge >= 0 && draft.maxAge <= 32767) &&
  (draft.minAge === null || draft.maxAge === null || draft.minAge <= draft.maxAge));
const canDismiss = async () => !saving.value;
let request = 0;
async function load() {
  const current = ++request;
  loading.value = true;
  listError.value = '';
  try {
    const result = await catalogApi.listAgeGroups(props.sportTypeId, props.federationId, true, seasonId.value || undefined);
    if (current === request) items.value = result.items;
  } catch (cause) { if (current === request) listError.value = message(cause); }
  finally { if (current === request) loading.value = false; }
}
watch(() => [props.sportTypeId, props.federationId, seasonId.value], () => { items.value = []; opened.value = false; void load(); }, { immediate: true });
function edit(group?: AgeGroup) {
  if (saving.value) return;
  editingId.value = group?.id ?? null;
  Object.assign(draft, fields(group));
  usage.value = null;
  error.value = '';
  opened.value = true;
}
function fields(group?: AgeGroup): AgeGroupDraft {
  return { code: group?.code ?? '', label: group?.label ?? '',
    minAge: group?.minAge ?? null, maxAge: group?.maxAge ?? null, genderCategory: group?.genderCategory ?? 'open' };
}
function message(cause: unknown) {
  if (cause instanceof ApiError) {
    if (cause.code === 'AGE_GROUP_CODE_EXISTS' || cause.code === 'CONFLICT') return t('ui.ageGroupCodeExists');
    if (cause.code === 'AGE_GROUP_SEASON_REQUIRED') return t('ui.ageSelectSeason');
    if (cause.code === 'AGE_GROUP_IN_USE') return t('ui.ageGroupInUse');
  }
  return t('ui.ageGroupActionFailed');
}
function age(value: unknown) { return value === '' || value == null ? null : Number(value); }
function close() { if (!saving.value) opened.value = false; }
async function finish() {
  // Release the Ionic dismiss guard BEFORE requesting dismissal. A rejected
  // dismissal otherwise leaves isOpen=false while the overlay is still visible.
  saving.value = false;
  await nextTick();
  opened.value = false;
  void load();
}
async function save() {
  if (saving.value || !valid.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (editingId.value) await catalogApi.saveAgeGroup(editingId.value, { ...draft, effectiveSeasonId: seasonId.value || undefined });
    else await catalogApi.createAgeGroup(props.sportTypeId, props.federationId, { ...draft, effectiveSeasonId: seasonId.value || undefined });
    await finish();
  } catch (cause) { error.value = message(cause); void load(); }
  finally { saving.value = false; }
}
async function requestDanger(action: typeof dangerAction.value) {
  const id = editingId.value;
  if (!id || saving.value || checking.value) return;
  checking.value = true;
  error.value = '';
  try {
    const result = await catalogApi.getAgeGroupUsage(id);
    if (!opened.value || editingId.value !== id) return;
    usage.value = result;
    if (action === 'delete' && result.total) { error.value = t('ui.ageGroupInUse'); return; }
    dangerAction.value = action;
    confirmOpen.value = true;
  } catch (cause) { error.value = message(cause); }
  finally { checking.value = false; }
}
async function applyDanger() {
  const group = selected.value;
  if (!group || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (dangerAction.value === 'delete') await catalogApi.deleteAgeGroup(group.id);
    else await catalogApi.saveAgeGroup(group.id, { ...fields(group), effectiveSeasonId: seasonId.value || undefined, isActive: dangerAction.value === 'reactivate' });
    await finish();
  } catch (cause) { error.value = message(cause); }
  finally { saving.value = false; }
}
const confirmTitle = computed(() => t(dangerAction.value === 'delete' ? 'ui.ageGroupDelete' : dangerAction.value === 'deactivate' ? 'ui.ageGroupDeactivate' : 'ui.ageGroupReactivate'));
const confirmMessage = computed(() => dangerAction.value === 'delete'
  ? t('ui.ageGroupDeleteConfirm', { name: selected.value?.label ?? '' })
  : t('ui.ageGroupStatusConfirm', { name: selected.value?.label ?? '', count: (usage.value?.teams ?? 0) + (usage.value?.opponentTeams ?? 0) }));
const confirmButtons = computed(() => [
  { text: t('ui.cancel'), role: 'cancel' },
  { text: confirmTitle.value, role: 'confirm' },
]);
function confirmDismissed(event: CustomEvent<{ role?: string }>) {
  confirmOpen.value = false;
  if (event.detail.role === 'confirm') void applyDanger();
}
</script>
<template>
  <section :aria-busy="loading">
    <IonItem><IonSelect :label="t('ui.ageSeason')" :value="seasonId" @ionChange="seasonId = $event.detail.value">
      <IonSelectOption value="">{{ t('ui.ageToday') }}</IonSelectOption>
      <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">{{ season.label }}</IonSelectOption>
    </IonSelect></IonItem>
    <div class="age-groups-heading">
      <h3>{{ t('ui.ageGroups') }}</h3>
      <IonButton v-if="!readOnly" fill="clear" :aria-label="t('ui.ageGroupAdd')" @click="edit()"><IonIcon :icon="addOutline" slot="icon-only" /></IonButton>
    </div>
    <p v-if="listError" class="notice danger" role="alert">{{ listError }}</p>
    <IonSpinner v-if="loading" />
    <IonList class="records-list" :aria-label="t('ui.activeAgeGroups')">
      <IonItem v-for="item in activeItems" :key="item.id" :button="!readOnly" :detail="!readOnly" @click="!readOnly && edit(item)">
        <IonLabel><h2>{{ item.label }}</h2><p>{{ item.code }}</p></IonLabel>
      </IonItem>
    </IonList>
    <p v-if="!loading && !items.length">{{ t('ui.noAgeGroups') }}</p>
    <section v-if="inactiveItems.length" class="inactive-age-groups">
      <h3>{{ t('ui.inactiveAgeGroups') }}</h3>
      <IonList class="records-list" :aria-label="t('ui.inactiveAgeGroups')">
        <IonItem v-for="item in inactiveItems" :key="item.id" :button="!readOnly" :detail="!readOnly" @click="!readOnly && edit(item)">
          <IonLabel><h2>{{ item.label }}</h2><p>{{ item.code }}</p></IonLabel>
          <IonNote slot="end">{{ t('ui.ageGroupInactive') }}</IonNote>
        </IonItem>
      </IonList>
    </section>
    <IonModal class="age-group-editor" :is-open="opened" :can-dismiss="canDismiss" @didDismiss.stop="opened = false">
      <IonHeader><IonToolbar>
        <IonButtons slot="start"><IonButton :disabled="saving" :aria-label="t('ui.close')" @click="close"><IonIcon :icon="arrowBackOutline" slot="icon-only" /></IonButton></IonButtons>
        <IonTitle>{{ editingId ? draft.label : t('ui.ageGroupAdd') }}</IonTitle>
        <IonButtons slot="end"><IonButton :disabled="saving || !valid" @click="save">{{ t('ui.save') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <h2>{{ federationName }}</h2>
        <p v-if="seasonId">{{ t('ui.ageEffectiveFrom', { season: seasons.find(s => s.id === seasonId)?.label }) }}</p>
        <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
        <IonButton v-if="error && duplicate" fill="clear" @click="edit(duplicate)">{{ t('ui.openExistingAgeGroup') }}</IonButton>
        <form @submit.prevent="save"><IonList>
          <IonItem><IonInput :label="t('ui.ageGroupCode')" label-placement="stacked" :value="draft.code" :maxlength="100" :readonly="saving || Boolean(editingId && seasonId)" @ionInput="draft.code = String($event.detail.value ?? '')" /></IonItem>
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
        <section v-if="selected" class="age-group-danger-zone" aria-labelledby="age-group-danger-title">
          <h3 id="age-group-danger-title">Danger Zone</h3>
          <p>{{ t('ui.ageGroupDangerHint') }}</p>
          <IonButton v-if="selected.isActive" color="danger" fill="outline" :disabled="saving || checking" @click="requestDanger('deactivate')">{{ t('ui.ageGroupDeactivate') }}</IonButton>
          <IonButton v-else :disabled="saving || checking" @click="requestDanger('reactivate')">{{ t('ui.ageGroupReactivate') }}</IonButton>
          <p v-if="usage?.total">{{ t('ui.ageGroupLinkedRecords', { count: usage.total }) }}</p>
          <IonButton color="danger" :disabled="saving || checking" @click="requestDanger('delete')">{{ t('ui.ageGroupDelete') }}</IonButton>
        </section>
      </IonContent>
      <IonAlert :is-open="confirmOpen" :header="confirmTitle" :message="confirmMessage" :buttons="confirmButtons" @didDismiss.stop="confirmDismissed($event)" />
    </IonModal>
  </section>
</template>
<style scoped>
.age-groups-heading { display: flex; align-items: center; gap: 6px; }
.age-group-danger-zone { margin-top: 32px; padding: 16px; border: 1px solid var(--ion-color-danger); border-radius: 8px; background: rgba(var(--ion-color-danger-rgb), 0.08); }
.age-group-danger-zone h3 { margin-top: 0; color: var(--ion-color-danger); }
.inactive-age-groups { margin-top: 24px; }
</style>
<style>
ion-modal.age-group-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
</style>
