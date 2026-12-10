<script setup lang="ts">
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '../services/catalogApi.js';
import { gamesApi } from '../services/gamesApi.js';
import { competitionPhaseKinds, type CompetitionPhase, type PhaseKind } from '../services/statisticsScope.js';

const props = defineProps<{ editionId: string; canManage: boolean }>();
const { t } = useI18n({ useScope: 'global' });
const phases = ref<CompetitionPhase[]>([]);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const editing = ref<CompetitionPhase | null>(null);
const formOpen = ref(false);
const name = ref('');
const kind = ref<PhaseKind>('regular');

function describe(cause: unknown) {
  if (cause instanceof ApiError && cause.code === 'COMPETITION_PHASE_IN_USE') return t('ui.competitionPhaseInUse');
  return cause instanceof Error ? cause.message : t('ui.changeSaveFailed');
}
async function load() {
  loading.value = true;
  try {
    phases.value = (await gamesApi.listCompetitionPhases(props.editionId)).items;
  } catch (cause) {
    error.value = describe(cause);
  } finally {
    loading.value = false;
  }
}
onMounted(() => void load());

function openForm(phase: CompetitionPhase | null) {
  if (!props.canManage || saving.value) return;
  editing.value = phase;
  kind.value = phase?.kind ?? 'regular';
  name.value = phase?.name ?? '';
  error.value = '';
  formOpen.value = true;
}
async function save() {
  if (!props.canManage || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await gamesApi.saveCompetitionPhase(props.editionId, editing.value?.id ?? null, {
      kind: kind.value, name: name.value.trim() || t('ui.competitionPhase_' + kind.value),
    });
    formOpen.value = false;
    await load();
  } catch (cause) {
    error.value = describe(cause);
  } finally {
    saving.value = false;
  }
}
async function remove(id: string) {
  if (!props.canManage || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await gamesApi.deleteCompetitionPhase(props.editionId, id);
    await load();
  } catch (cause) {
    error.value = describe(cause);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
  <IonSpinner v-if="loading" name="crescent" />
  <IonList v-else-if="phases.length" class="records-list">
    <IonItem v-for="phase in phases" :key="phase.id">
      <IonLabel><h3>{{ phase.name }}</h3><p>{{ t('ui.competitionPhase_' + phase.kind) }}</p></IonLabel>
      <template v-if="canManage">
        <IonButton slot="end" fill="clear" :disabled="saving" @click="openForm(phase)">{{ t('ui.edit') }}</IonButton>
        <IonButton slot="end" fill="clear" :disabled="saving || formOpen" @click="remove(phase.id)">{{ t('ui.remove') }}</IonButton>
      </template>
    </IonItem>
  </IonList>
  <p v-else-if="!error" class="empty">{{ t('ui.noCompetitionPhases') }}</p>
  <IonButton v-if="canManage && !formOpen" fill="outline" :disabled="loading || saving" @click="openForm(null)">
    {{ t('ui.competitionPhaseAdd') }}
  </IonButton>
  <div v-if="canManage && formOpen" class="section-form">
    <IonList>
      <IonItem>
        <IonSelect :label="t('ui.type')" label-placement="stacked" v-model="kind" :disabled="saving">
          <IonSelectOption v-for="option in competitionPhaseKinds" :key="option" :value="option">
            {{ t('ui.competitionPhase_' + option) }}
          </IonSelectOption>
        </IonSelect>
      </IonItem>
      <IonItem>
        <IonInput :label="t('ui.competitionPhaseName')" label-placement="stacked" v-model="name" :maxlength="100"
          :placeholder="t('ui.competitionPhase_' + kind)" :readonly="saving" />
      </IonItem>
    </IonList>
    <IonButton :disabled="saving" @click="save">{{ t('ui.save') }}</IonButton>
    <IonButton fill="clear" :disabled="saving" @click="formOpen = false">{{ t('ui.cancel') }}</IonButton>
  </div>
</template>
