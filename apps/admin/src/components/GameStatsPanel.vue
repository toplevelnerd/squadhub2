<script setup lang="ts">
import { IonButton, IonItem, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gameStatsApi, type StatsBoard, type StatValue } from '../services/gameStatsApi.js';

const props = defineProps<{ editable: boolean; gameId: string; teams: { id: string; name: string }[] }>();
const { t } = useI18n({ useScope: 'global' });
const teamId = ref(props.teams[0]?.id ?? '');
const board = ref<StatsBoard | null>(null);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const draft = ref<Record<string, string>>({});
let sequence = 0;

const key = (id: string | null, code: string) => (id ?? 'team') + ':' + code;
const persisted = computed(() => new Map((board.value?.values ?? []).map(
  (v) => [key(v.playerId, v.code), v.value] as const,
)));
const teamMetrics = computed(() => board.value?.metrics.filter((m) =>
  m.scope === 'team' && (m.enabled || persisted.value.has(key(null, m.code)))) ?? []);
const playerMetrics = computed(() => {
  const recorded = new Set(board.value?.values.filter((v) => v.playerId !== null).map((v) => v.code));
  return board.value?.metrics.filter((m) => m.scope === 'player' && (m.enabled || recorded.has(m.code))) ?? [];
});
const players = computed(() => board.value?.players ?? []);
const changes = computed(() => {
  const result: StatValue[] = [];
  const collect = (id: string | null, metrics: typeof teamMetrics.value) => {
    for (const metric of metrics) {
      if (!metric.enabled) continue;
      const cell = key(id, metric.code);
      if (!(cell in draft.value)) continue;
      const input = draft.value[cell].trim();
      const value = input === '' ? null : Number(input);
      if (value !== (persisted.value.get(cell) ?? null)) result.push({ code: metric.code, playerId: id, value });
    }
  };
  collect(null, teamMetrics.value);
  for (const player of players.value) collect(player.id, playerMetrics.value);
  return result;
});

function displayValue(id: string | null, code: string) {
  const cell = key(id, code);
  return draft.value[cell] ?? persisted.value.get(cell) ?? '';
}
function edit(id: string | null, code: string, event: Event) {
  draft.value[key(id, code)] = (event.target as HTMLInputElement).value;
  error.value = '';
  notice.value = '';
}
function reset() {
  draft.value = {};
  error.value = '';
  notice.value = '';
}
async function load() {
  const request = ++sequence;
  board.value = null;
  reset();
  loading.value = Boolean(teamId.value);
  if (!teamId.value) return;
  try {
    const next = await gameStatsApi.get(props.gameId, teamId.value);
    if (request === sequence) board.value = next;
  } catch (cause) {
    if (request === sequence) error.value = cause instanceof Error ? cause.message : t('ui.actionFailed');
  } finally {
    if (request === sequence) loading.value = false;
  }
}
async function save() {
  if (!props.editable || saving.value || !board.value || !teamId.value) return;
  const values = changes.value;
  if (!values.length) return;
  if (values.some((v) => v.value !== null && !Number.isFinite(v.value))) {
    error.value = t('ui.statInvalidValue');
    return;
  }
  saving.value = true;
  error.value = '';
  notice.value = '';
  const game = props.gameId;
  const team = teamId.value;
  const request = sequence;
  try {
    // The shared REST/MCP endpoint accepts up to 500 changed measurements per request.
    for (let offset = 0; offset < values.length; offset += 500) {
      const next = await gameStatsApi.save(game, team, values.slice(offset, offset + 500));
      if (request !== sequence) return;
      board.value = next;
    }
    reset();
    notice.value = t('ui.statsSaved');
  } catch (cause) {
    if (request === sequence) error.value = cause instanceof Error ? cause.message : t('ui.actionFailed');
  } finally { saving.value = false; }
}
watch(() => props.gameId, () => {
  const initialTeam = props.teams[0]?.id ?? '';
  if (teamId.value === initialTeam) void load();
  else teamId.value = initialTeam;
});
watch(teamId, () => void load(), { immediate: true });
</script>

<template>
  <section :aria-busy="loading || saving">
    <IonItem v-if="teams.length > 1">
      <IonSelect :label="t('ui.team')" :value="teamId" :disabled="loading || saving || changes.length > 0"
        @ionChange="teamId = String($event.detail.value ?? '')">
        <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">{{ team.name }}</IonSelectOption>
      </IonSelect>
    </IonItem>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <IonSpinner v-if="loading" />
    <form v-else-if="board" @submit.prevent="save">
      <h3>{{ t('ui.statScope_player') }}</h3>
      <p v-if="editable">{{ t('ui.statBlankHint') }}</p>
      <p v-if="!players.length" class="empty">{{ t('ui.noPlayers') }}</p>
      <p v-else-if="!playerMetrics.length" class="empty">{{ t('ui.noStatFields') }}</p>
      <div v-else class="stat-scroll" role="region" :aria-label="t('ui.gameStatistics')" tabindex="0">
        <table class="stat-grid">
          <thead>
            <tr>
              <th scope="col">{{ t('ui.player') }}</th>
              <th v-for="metric in playerMetrics" :key="metric.code" scope="col">
                {{ metric.label }}
                <small v-if="metric.unit === 'minutes' || metric.unit === 'percent'">
                  {{ t('ui.statUnit_' + metric.unit) }}
                </small>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="player in players" :key="player.id">
              <th scope="row">{{ player.firstName }} {{ player.lastName }}</th>
              <td v-for="metric in playerMetrics" :key="metric.code">
                <input v-if="editable && metric.enabled" type="number"
                  :aria-label="`${player.firstName} ${player.lastName}: ${metric.label}`"
                  :disabled="saving" :value="displayValue(player.id, metric.code)"
                  min="0" :max="metric.unit === 'percent' ? 100 : 999999999"
                  :step="metric.unit === 'count' ? '1' : 'any'"
                  :inputmode="metric.unit === 'count' ? 'numeric' : 'decimal'"
                  @input="edit(player.id, metric.code, $event)" />
                <span v-else class="archived-value">{{ displayValue(player.id, metric.code) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <template v-if="teamMetrics.length">
        <h3>{{ t('ui.statScope_team') }}</h3>
        <div class="team-fields">
          <label v-for="metric in teamMetrics" :key="metric.code">
            <span>{{ metric.label }}</span>
            <input v-if="editable && metric.enabled" type="number" :disabled="saving"
              :value="displayValue(null, metric.code)" min="0"
              :max="metric.unit === 'percent' ? 100 : 999999999"
              :step="metric.unit === 'count' ? '1' : 'any'"
              :inputmode="metric.unit === 'count' ? 'numeric' : 'decimal'"
              @input="edit(null, metric.code, $event)" />
            <span v-else class="archived-value">{{ displayValue(null, metric.code) }}</span>
          </label>
        </div>
      </template>
      <div v-if="editable" class="stat-actions">
        <IonButton type="submit" :disabled="saving || !changes.length">{{ t('ui.save') }}</IonButton>
        <IonButton v-if="changes.length" type="button" fill="clear" :disabled="saving" @click="reset">
          {{ t('ui.cancel') }}
        </IonButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
.stat-scroll {
  --grid-line: var(--ion-color-step-200, #d8dce3);
  --grid-surface: var(--ion-background-color, #fff);
  max-height: min(54vh, 34rem);
  max-width: 100%;
  overflow: auto;
  border: 1px solid var(--grid-line);
  border-radius: .75rem;
}
.stat-grid { width: 100%; border-spacing: 0; font-variant-numeric: tabular-nums; }
.stat-grid th, .stat-grid td { padding: .45rem .6rem; border-bottom: 1px solid var(--grid-line); }
.stat-grid thead th {
  position: sticky; top: 0; z-index: 2;
  background: var(--ion-color-step-100, #eef0f4);
  min-width: 6.75rem; max-width: 11rem;
  overflow-wrap: anywhere; text-align: start;
  font-size: .875rem;
}
.stat-grid thead small { display: block; font-weight: normal; margin-top: .2em; }
.stat-grid th:first-child {
  position: sticky; inset-inline-start: 0; z-index: 1;
  min-width: min(10rem, 36vw); max-width: 14rem;
  text-align: start; overflow-wrap: anywhere; border-inline-end: 1px solid var(--grid-line);
}
.stat-grid tbody th { background: var(--grid-surface); font-size: .9rem; }
.stat-grid thead th:first-child { z-index: 3; }
.stat-grid tbody tr:focus-within td { background: rgba(var(--ion-color-primary-rgb, 199, 81, 51), .10); }
.stat-grid tbody tr:last-child > * { border-bottom: 0; }
input {
  width: 100%; min-width: 5rem; box-sizing: border-box; border-radius: .4rem;
  border: 1px solid var(--ion-color-step-250, #c8cdd6);
  background: var(--ion-background-color, #fff); color: var(--ion-text-color, #17202a);
  min-height: 2.45rem; padding: .45rem; font: inherit; font-variant-numeric: tabular-nums;
}
input:focus-visible, .stat-scroll:focus-visible { outline: 2px solid var(--ion-color-primary, #c75133); outline-offset: -2px; }
.archived-value { display: inline-block; color: var(--ion-color-medium-shade, #646978); }
.team-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(10rem, 100%), 1fr)); gap: .75rem; }
.team-fields label { display: grid; gap: .3rem; }
.stat-actions { display: flex; flex-wrap: wrap; margin-top: .75rem; }
</style>
