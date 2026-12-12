<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ResultFormat } from '../services/gamesApi.js';

type ScoreSide = 'homeScore' | 'awayScore';
const props = defineProps<{
  format?: ResultFormat | null;
  home: string;
  away: string;
  rows: { number: number; homeScore: number | null; awayScore: number | null }[];
  editable?: boolean;
}>();
const emit = defineEmits<{ change: [number: number, side: ScoreSide, value: string] }>();
const { t } = useI18n({ useScope: 'global' });
const columns = computed(() => [
  { key: 'homeScore' as const, name: props.home },
  { key: 'awayScore' as const, name: props.away },
]);
const unit = computed(() => {
  if (props.format?.mode === 'sets_won') return t('ui.set');
  if (props.format?.unit === 'quarter') return t('ui.quarterHeader');
  return t('ui.period_' + (props.format?.unit ?? 'period'));
});
function rowLabel(number: number) {
  const format = props.format;
  return format?.mode === 'sum' && number > format.regularCount ? 'OT' + (number - format.regularCount) : number;
}
</script>

<template>
  <table class="period-table" :aria-label="t('ui.gameResultSection')">
    <colgroup><col class="period-column" /><col /><col /></colgroup>
    <thead><tr>
      <th scope="col">{{ unit }}</th>
      <th v-for="column in columns" :key="column.key" scope="col">{{ column.name }}</th>
    </tr></thead>
    <tbody>
      <tr v-for="row in rows" :key="row.number">
        <th scope="row">{{ rowLabel(row.number) }}</th>
        <td v-for="column in columns" :key="column.key">
          <input v-if="editable" type="number" min="0" inputmode="numeric"
            :aria-label="column.name + ', ' + unit + ' ' + rowLabel(row.number)"
            :value="row[column.key] ?? ''"
            @input="emit('change', row.number, column.key, ($event.target as HTMLInputElement).value)" />
          <template v-else>{{ row[column.key] }}</template>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.period-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
  margin-block: 0.75rem;
}
.period-column { width: 23%; }
th, td { text-align: center; padding: 0.5rem clamp(0.4rem, 2vw, 1rem); border-bottom: 1px solid var(--sh-line); }
thead th { background: var(--sh-canvas); overflow-wrap: anywhere; line-height: 1.3; }
input {
  width: 100%; max-width: 7rem; min-height: 2.5rem; box-sizing: border-box;
  text-align: center; font: inherit; color: inherit; background: var(--sh-surface);
  border: 1px solid var(--sh-line); border-radius: 0.4rem;
}
</style>
