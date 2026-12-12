<script setup lang="ts">
import { IonSpinner } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gameStatsApi, type TeamPlayerStats } from '../services/gameStatsApi.js';
import type { RosterEntry } from '../services/playersApi.js';
import type { StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{ teamId: string; seasonId: string; roster: RosterEntry[]; activePlayerId: string; scope: StatisticsScope }>();
const emit = defineEmits<{ 'select-player': [id: string] }>();
const { t, locale } = useI18n({ useScope: 'global' });
const stats = ref<TeamPlayerStats | null>(null);
const busy = ref(false);
const failed = ref(false);
const expandedWidth = ref(0);
const scrollProgress = ref(0);
// Use the first third of the gesture to shrink the name before fading it out.
const shrink = computed(() => Math.min(1, scrollProgress.value * 3));
const blend = computed(() => Math.max(0, (scrollProgress.value * 3 - 1) / 2));
const columnStyle = computed(() => ({
  '--name-size': (1 - shrink.value * 0.18) + 'em',
  '--name-opacity': 1 - blend.value,
  '--name-line': ((1 - blend.value) * 1.25) + 'em',
  '--number-size': (0.82 + blend.value * 0.30) + 'em',
  '--column-blend': blend.value,
}));
function onHorizontalScroll(event: Event) {
  const viewport = event.currentTarget as HTMLElement;
  // Preserve scroll range when the first column shrinks, including on narrow overflows.
  const offset = Math.max(0, viewport.scrollLeft);
  if (!offset) {
    expandedWidth.value = 0;
    scrollProgress.value = 0;
    return;
  }
  if (!expandedWidth.value) expandedWidth.value = viewport.scrollWidth;
  const distance = Math.min(120, Math.max(1, expandedWidth.value - viewport.clientWidth));
  scrollProgress.value = Math.min(1, offset / distance);
}
const sortKey = ref('player');
const ascending = ref(true);
const number = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }));
const collator = computed(() => new Intl.Collator(locale.value, { sensitivity: 'base' }));
const values = computed(() => new Map(stats.value?.values.map((v) => [
  v.playerId + ':' + v.code, v.total ?? v.average,
] as const)));
function value(id: string, code: string) { return values.value.get(id + ':' + code) ?? null; }
function display(id: string, code: string) {
  const n = value(id, code);
  return n === null ? '—' : number.value.format(n);
}
function sort(key: string) {
  if (key === sortKey.value) ascending.value = !ascending.value;
  else { sortKey.value = key; ascending.value = key === 'player'; }
}
function direction(key: string): 'ascending' | 'descending' | undefined {
  return sortKey.value !== key ? undefined : ascending.value ? 'ascending' : 'descending';
}
const sorted = computed(() => [...props.roster].sort((a, b) => {
  const names = collator.value.compare(a.firstName + ' ' + a.lastName, b.firstName + ' ' + b.lastName) ||
    a.playerId.localeCompare(b.playerId);
  const sign = ascending.value ? 1 : -1;
  if (sortKey.value === 'player') return names * sign;
  const code = sortKey.value.slice(7);
  const left = value(a.playerId, code);
  const right = value(b.playerId, code);
  if (left === null) return right === null ? names : 1;
  if (right === null) return -1;
  return (left - right) * sign || names;
}));
watch(() => [props.teamId, props.seasonId, props.scope] as const, async ([team, season, scope], _old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  expandedWidth.value = 0;
  scrollProgress.value = 0;
  stats.value = null;
  busy.value = true;
  failed.value = false;
  sortKey.value = 'player';
  ascending.value = true;
  try {
    const result = await gameStatsApi.teamPlayers(team, season, scope);
    if (current) stats.value = result;
  } catch {
    if (current) failed.value = true;
  } finally {
    if (current) busy.value = false;
  }
}, { immediate: true });
</script>

<template>
  <section class="stats-panel stats-panel-secondary" :aria-busy="busy">
    <IonSpinner v-if="busy" name="crescent" />
    <p v-else-if="failed" class="notice danger" role="alert">{{ t('ui.teamStatsFailed') }}</p>
    <template v-else-if="stats && roster.length">
      <p class="grid-hint">{{ t('ui.teamPlayerStatsHint') }}</p>
      <div class="stats-scroll" :style="columnStyle" :class="{ compact: scrollProgress === 1 }" @scroll.passive="onHorizontalScroll" role="region" :aria-label="t('ui.teamPlayerStatsTab')" tabindex="0">
        <table :style="expandedWidth ? { minWidth: expandedWidth + 'px' } : undefined">
          <thead>
            <tr>
              <th scope="col" :aria-sort="direction('player')">
                <button type="button" :aria-label="t('ui.player')" @click="sort('player')">{{ blend >= 0.5 ? '#' : t('ui.player') }}
                  <span v-if="direction('player')" aria-hidden="true">{{ ascending ? '↑' : '↓' }}</span>
                </button>
              </th>
              <th v-for="metric in stats.metrics" :key="metric.code" scope="col" :aria-sort="direction('metric:' + metric.code)">
                <button type="button" @click="sort('metric:' + metric.code)">
                  {{ metric.label }}{{ metric.unit === 'percent' ? ' (%)' : '' }}
                  <span v-if="direction('metric:' + metric.code)" aria-hidden="true">{{ ascending ? '↑' : '↓' }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="player in sorted" :key="player.playerId" :class="{ selected: activePlayerId === player.playerId }"
              @click="emit('select-player', player.playerId)">
              <th scope="row">
                <button type="button" :aria-label="[player.firstName, player.lastName, player.jerseyNumber != null ? '#' + player.jerseyNumber : ''].filter(Boolean).join(' ')" :aria-pressed="activePlayerId === player.playerId"
                  @click.stop="emit('select-player', player.playerId)">
                  <span v-if="scrollProgress < 1" class="player-name">{{ player.firstName }} {{ player.lastName }}</span>
                  <small>{{ player.jerseyNumber != null ? '#' + player.jerseyNumber : '—' }}</small>
                </button>
              </th>
              <td v-for="metric in stats.metrics" :key="metric.code">{{ display(player.playerId, metric.code) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p v-else class="empty">{{ t('ui.noRoster') }}</p>
  </section>
</template>

<style scoped>
.grid-hint { font-size: .85rem; margin: 0 0 .65rem; color: var(--sh-muted); }
.stats-scroll { width: 100%; overflow: auto; border: 1px solid var(--stats-border); border-radius: .65rem; }
table { width: 100%; border-spacing: 0; font-variant-numeric: tabular-nums; }
th, td { border-bottom: 1px solid var(--sh-line); padding: .5rem .65rem; }
td { text-align: right; }
tbody tr { cursor: pointer; --row-surface: var(--sh-surface); }
tbody tr.selected {
  --row-surface: color-mix(in srgb, var(--sh-turquoise) 20%, var(--sh-surface));
}
tbody tr.selected th { box-shadow: inset .2rem 0 var(--sh-turquoise); }
tbody tr:last-child > * { border-bottom: 0; }
tbody th, tbody td { background: var(--row-surface); }
thead th { min-width: 6rem; background: var(--stats-wash); }
th:first-child { position: sticky; inset-inline-start: 0; z-index: 1; --wide: min(12rem, 41vw);
  --column-width: calc(var(--wide) + (3.5rem - var(--wide)) * var(--column-blend));
  padding-inline: calc(.65rem - .30rem * var(--column-blend)); width: var(--column-width); min-width: var(--column-width); max-width: var(--column-width); border-inline-end: 1px solid var(--sh-line); }
tbody th button { position: relative; display: flex; flex-direction: column; justify-content: center; min-height: 2.5rem; }
.player-name { display: block; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-size: var(--name-size); line-height: var(--name-line); opacity: var(--name-opacity); }
.compact th:first-child button { text-align: center; }
th button { width: 100%; background: transparent; color: inherit; font: inherit; text-align: start; padding: 0; }
th button:focus-visible, .stats-scroll:focus-visible { outline: 2px solid var(--stats-accent); outline-offset: 2px; }
th small { position: relative; left: calc(50% * var(--column-blend)); transform: translateX(calc(-50% * var(--column-blend))); align-self: flex-start; display: block; font-size: var(--number-size); font-weight: 600;
  margin-top: calc(.18rem * var(--name-opacity)); white-space: nowrap; }
</style>
