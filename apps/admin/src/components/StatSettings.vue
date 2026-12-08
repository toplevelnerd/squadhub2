<script setup lang="ts">
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner, IonToggle } from '@ionic/vue';
import { onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { gameStatsApi, type StatMetric } from '../services/gameStatsApi.js';

const props = defineProps<{ clubId: string }>();
const { t } = useI18n({ useScope: 'global' });
const metrics = ref<StatMetric[]>([]);
const loading = ref(false);
const saving = ref(false);
const newOpen = ref(false);
const error = ref('');
const draft = reactive<StatMetric>({ code: '', label: '', scope: 'player', unit: 'count', enabled: true });
const explain = (cause: unknown) => cause instanceof Error ? cause.message : t('ui.actionFailed');
async function load() {
  loading.value = true;
  try { metrics.value = (await gameStatsApi.metrics(props.clubId)).items; }
  catch (cause) { error.value = explain(cause); }
  finally { loading.value = false; }
}
function makeCode(label: string) {
  return label.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 33);
}
function openCustom() {
  Object.assign(draft, { code: '', label: '', scope: 'player', unit: 'count', enabled: true });
  newOpen.value = true;
}
async function saveMetric(metric: StatMetric, custom = false) {
  if (saving.value || !metric.label.trim()) return;
  const root = 'custom_' + (makeCode(metric.label) || 'stat');
  const existing = new Set(metrics.value.map((row) => row.code));
  let code = custom ? root : metric.code;
  if (custom) for (let n = 2; existing.has(code); n++) code = root.slice(0, 35) + '_' + n;
  saving.value = true;
  error.value = '';
  try {
    metrics.value = (await gameStatsApi.configure(props.clubId, { ...metric, code })).items;
    if (custom) newOpen.value = false;
  } catch (cause) { error.value = explain(cause); }
  finally { saving.value = false; }
}
onMounted(() => void load());
</script>

<template>
  <section class="section-form" :aria-busy="loading || saving">
    <h3>{{ t('ui.statSettings') }}</h3>
    <p>{{ t('ui.statSettingsHint') }}</p>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" />
    <template v-else>
      <IonList>
        <IonItem v-for="stat in metrics" :key="stat.code">
          <IonLabel>
            <h2>{{ stat.label }}</h2>
            <p>{{ t('ui.statScope_' + stat.scope) }} · {{ t('ui.statUnit_' + stat.unit) }}</p>
          </IonLabel>
          <IonToggle slot="end" :checked="stat.enabled" :disabled="saving" :aria-label="stat.label"
            @ionChange="saveMetric({ ...stat, enabled: $event.detail.checked })" />
        </IonItem>
      </IonList>
      <IonButton v-if="!newOpen" fill="outline" @click="openCustom">{{ t('ui.addStatMetric') }}</IonButton>
      <div v-else class="section-form">
        <IonItem>
          <IonInput v-model="draft.label" :label="t('ui.statMetricLabel')" label-placement="stacked" :maxlength="80" />
        </IonItem>
        <IonItem>
          <IonSelect v-model="draft.scope" :label="t('ui.statScope')" label-placement="stacked">
            <IonSelectOption value="player">{{ t('ui.statScope_player') }}</IonSelectOption>
            <IonSelectOption value="team">{{ t('ui.statScope_team') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonSelect v-model="draft.unit" :label="t('ui.statUnit')" label-placement="stacked">
            <IonSelectOption value="count">{{ t('ui.statUnit_count') }}</IonSelectOption>
            <IonSelectOption value="minutes">{{ t('ui.statUnit_minutes') }}</IonSelectOption>
            <IonSelectOption value="percent">{{ t('ui.statUnit_percent') }}</IonSelectOption>
            <IonSelectOption value="number">{{ t('ui.statUnit_number') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonButton :disabled="saving || !draft.label.trim()" @click="saveMetric(draft, true)">{{ t('ui.save') }}</IonButton>
        <IonButton fill="clear" :disabled="saving" @click="newOpen = false">{{ t('ui.close') }}</IonButton>
      </div>
    </template>
  </section>
</template>
