<script setup lang="ts">
import { IonButton, IonInput, IonItem, IonList, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gameStatsApi, type StatsBoard, type StatValue } from '../services/gameStatsApi.js';

const props = defineProps<{ gameId: string; teams: { id: string; name: string }[] }>();
const { t } = useI18n({ useScope: 'global' });
const teamId = ref(props.teams[0]?.id ?? '');
const subject = ref('team');
const board = ref<StatsBoard | null>(null);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const draft = ref<Record<string, string>>({});
let sequence = 0;
const active = computed(() => board.value?.metrics.filter((m) =>
  m.scope === (subject.value === 'team' ? 'team' : 'player') &&
  (m.enabled || board.value?.values.some((v) => v.code === m.code &&
    v.playerId === (subject.value === 'team' ? null : subject.value)))) ?? []);
function applyDraft() {
  const id = subject.value === 'team' ? null : subject.value;
  draft.value = Object.fromEntries((board.value?.values ?? [])
    .filter((v) => v.playerId === id).map((v) => [v.code, String(v.value)]));
}
function selectSubject(value: string) {
  if (saving.value) return;
  subject.value = value;
  error.value = '';
  notice.value = '';
  applyDraft();
}
async function load() {
  const request = ++sequence;
  board.value = null;
  subject.value = 'team';
  draft.value = {};
  error.value = '';
  notice.value = '';
  if (!teamId.value) return;
  loading.value = true;
  try {
    const b = await gameStatsApi.get(props.gameId, teamId.value);
    if (request !== sequence) return;
    board.value = b;
    if (!b.metrics.some((m) => m.enabled && m.scope === 'team') && b.players.length) subject.value = b.players[0].id;
    applyDraft();
  } catch (cause) {
    if (request === sequence) error.value = cause instanceof Error ? cause.message : t('ui.actionFailed');
  } finally { if (request === sequence) loading.value = false; }
}
async function save() {
  if (saving.value || !board.value || !teamId.value) return;
  const id = subject.value === 'team' ? null : subject.value;
  const values: StatValue[] = active.value.filter((x) => x.enabled).flatMap((metric) => {
    const before = board.value?.values.find((v) => v.playerId === id && v.code === metric.code)?.value ?? null;
    const text = draft.value[metric.code]?.trim() ?? '';
    const value = text ? Number(text) : null;
    return value === before ? [] : [{ code: metric.code, playerId: id, value }];
  });
  if (!values.length) return;
  if (values.some((v) => v.value !== null && !Number.isFinite(v.value))) {
    error.value = t('ui.statInvalidValue');
    return;
  }
  saving.value = true;
  error.value = '';
  notice.value = '';
  try {
    board.value = await gameStatsApi.save(props.gameId, teamId.value, values);
    applyDraft();
    notice.value = t('ui.statsSaved');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.actionFailed'); }
  finally { saving.value = false; }
}
watch(teamId, () => void load(), { immediate: true });
</script>

<template>
  <section :aria-busy="loading || saving">
    <IonItem v-if="teams.length > 1">
      <IonSelect :label="t('ui.team')" :value="teamId" :disabled="saving"
        @ionChange="teamId = String($event.detail.value ?? '')">
        <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">{{ team.name }}</IonSelectOption>
      </IonSelect>
    </IonItem>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <IonSpinner v-if="loading" />
    <template v-else-if="board">
      <IonItem>
        <IonSelect :label="t('ui.statSubject')" :value="subject" :disabled="saving"
          @ionChange="selectSubject(String($event.detail.value ?? 'team'))">
          <IonSelectOption value="team">{{ t('ui.statScope_team') }}</IonSelectOption>
          <IonSelectOption v-for="p in board.players" :key="p.id" :value="p.id">
            {{ p.firstName }} {{ p.lastName }}
          </IonSelectOption>
        </IonSelect>
      </IonItem>
      <p>{{ t('ui.statBlankHint') }}</p>
      <IonList v-if="active.length">
        <IonItem v-for="metric in active" :key="metric.code">
          <IonInput :label="metric.label" type="number" label-placement="stacked" :min="0"
            :step="metric.unit === 'count' ? '1' : '0.001'" :readonly="!metric.enabled || saving"
            :value="draft[metric.code] ?? ''"
            @ionInput="draft[metric.code] = String($event.detail.value ?? '')" />
        </IonItem>
      </IonList>
      <p v-else class="empty">{{ t('ui.noStatFields') }}</p>
      <IonButton :disabled="saving || !active.some((m) => m.enabled)" @click="save">{{ t('ui.save') }}</IonButton>
    </template>
  </section>
</template>
