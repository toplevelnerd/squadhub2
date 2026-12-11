<script setup lang="ts">
import { IonChip, IonIcon, IonPopover, IonSpinner } from '@ionic/vue';
import { informationCircleOutline } from 'ionicons/icons';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type TeamMatchOutcome, type TeamResultsSummary } from '../services/gamesApi.js';
import type { StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{
  teamId: string; seasonId: string; mode: 'dashboard' | 'players'; rosterBusy?: boolean;
  scope: StatisticsScope;
  player?: { playerId: string; firstName: string; lastName: string };
}>();
const { t, locale, d } = useI18n({ useScope: 'global' });
const data = ref<TeamResultsSummary | null>(null);
const busy = ref(false);
const failed = ref(false);
const playerBusy = ref(false);
const playerFailed = ref(false);
const playerSeries = ref<NonNullable<TeamResultsSummary['playerSeries']>>([]);
const playerMetric = ref<TeamResultsSummary['playerMetric']>();
const playerName = computed(() => props.player ? props.player.firstName + ' ' + props.player.lastName : '');
const chartTitle = computed(() => props.player
  ? (playerMetric.value === 'goals'
    ? t('ui.teamStatsPlayerGoals', { player: playerName.value })
    : playerMetric.value === 'points'
      ? t('ui.teamStatsPlayerChart', { player: playerName.value })
      : playerName.value)
  : t(props.mode === 'players' ? 'ui.teamPlayerChartTitle' : 'ui.teamStatsTeamChart'));
const labels = {
  win: () => t('ui.teamStatsWin'), loss: () => t('ui.teamStatsLoss'), draw: () => t('ui.teamStatsDraw'),
};
const short = {
  win: () => t('ui.teamStatsWinShort'), loss: () => t('ui.teamStatsLossShort'), draw: () => t('ui.teamStatsDrawShort'),
};
const scoringRows = [
  { key: 'overall', label: 'All' },
  { key: 'win', label: 'Win' },
  { key: 'loss', label: 'Loss' },
  { key: 'draw', label: 'Draw' },
] as const;
const scoreHelpId = useId();
const scoreColumns = [
  { label: 'PFA', title: 'ui.teamStatsFor', help: 'ui.teamStatsForHelp' },
  { label: 'PAA', title: 'ui.teamStatsAgainst', help: 'ui.teamStatsAgainstHelp' },
];
const formatter = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }));
function format(value: number | null) {
  return value === null ? '—' : formatter.value.format(value);
}
function tone(outcome: TeamMatchOutcome) {
  return outcome === 'win' ? 'success' : outcome === 'loss' ? 'danger' : 'medium';
}
watch(() => [props.teamId, props.seasonId, props.mode, props.scope] as const, async ([team, season, mode, scope], _old, onCleanup) => {
  if (mode !== 'dashboard') return;
  let valid = true;
  onCleanup(() => { valid = false; });
  busy.value = true;
  failed.value = false;
  data.value = null;
  try {
    const summary = await gamesApi.teamResults(team, season, undefined, scope);
    if (valid) data.value = summary;
  } catch {
    if (valid) failed.value = true;
  } finally {
    if (valid) busy.value = false;
  }
}, { immediate: true });
watch(() => [props.teamId, props.seasonId, props.player?.playerId, props.scope] as const,
  async ([team, season, id, scope], _old, onCleanup) => {
  let valid = true;
  onCleanup(() => { valid = false; });
  playerBusy.value = !!id;
  playerFailed.value = false;
  playerSeries.value = [];
  playerMetric.value = undefined;
  if (!id) return;
  try {
    const result = await gamesApi.teamResults(team, season, id, scope);
    if (valid) {
      playerSeries.value = result.playerSeries ?? [];
      playerMetric.value = result.playerMetric;
    }
  } catch {
    if (valid) playerFailed.value = true;
  } finally {
    if (valid) playerBusy.value = false;
  }
}, { immediate: true });

const sets = computed(() => {
  if (props.player) {
    return [{ key: 'player', name: chartTitle.value, values: playerSeries.value.map((g) => g.value) }];
  }
  const games = data.value?.series ?? [];
  return [
    { key: 'for', name: t('ui.teamStatsChartScored'), values: games.map((g) => g.scored) },
    { key: 'against', name: t('ui.teamStatsChartConceded'), values: games.map((g) => g.conceded) },
  ];
});
const dates = computed(() => (props.player ? playerSeries.value : data.value?.series ?? []).map((g) => g.startsAt));
const hasValues = computed(() => sets.value.some((line) => line.values.some((v) => v !== null)));
const ceiling = computed(() => {
  const max = sets.value.reduce((largest, line) =>
    line.values.reduce<number>((value, point) => Math.max(value, point ?? 0), largest), 0);
  return Math.max(4, Math.ceil(max / 4) * 4);
});
const ticks = computed(() => [4, 3, 2, 1, 0].map((tick) => ceiling.value * tick / 4));
const x = (index: number) => dates.value.length > 1 ? 42 + index * 503 / (dates.value.length - 1) : 293.5;
const y = (value: number) => 160 - value * 138 / ceiling.value;
function pathOf(values: (number | null)[]) {
  let fromPrevious = false;
  return values.map((value, index) => {
    if (value === null) { fromPrevious = false; return ''; }
    const step = (fromPrevious ? 'L ' : 'M ') + x(index) + ' ' + y(value);
    fromPrevious = true;
    return step;
  }).join(' ');
}
</script>

<template>
  <section class="team-statistics" :aria-busy="busy">
    <IonSpinner v-if="mode === 'dashboard' && busy" name="crescent" />
    <p v-else-if="mode === 'dashboard' && failed" class="notice danger" role="alert">{{ t('ui.teamStatsFailed') }}</p>
    <p v-else-if="mode === 'dashboard' && !data?.scoring.overall.played" class="empty">{{ t('ui.teamStatsEmpty') }}</p>
    <template v-else>
      <div :class="mode === 'players' ? 'players-graph' : 'dashboard-grid'">
      <div v-if="mode === 'dashboard' && data" class="team-kpis">
      <div class="stats-table">
        <table :aria-label="t('ui.teamStatsTitle')">
          <thead><tr>
            <th scope="col">{{ t('ui.teamStatsOutcome') }}</th>
            <th scope="col">{{ t('ui.teamStatsPlayed') }}</th>
            <th v-for="column in scoreColumns" :key="column.label" scope="col">
              <button :id="scoreHelpId + '-' + column.label" type="button" class="score-help"
                aria-haspopup="dialog" :aria-label="column.label + ' · ' + t(column.title)">
                {{ column.label }}
                <IonIcon :icon="informationCircleOutline" aria-hidden="true" />
              </button>
              <IonPopover :trigger="scoreHelpId + '-' + column.label" side="bottom" alignment="end"
                class="score-help-popover" :aria-label="t(column.title)">
                <p>{{ t(column.help) }}</p>
              </IonPopover>
            </th>
          </tr></thead>
          <tbody><tr v-for="{ key, label } in scoringRows" :key="key">
            <th scope="row">{{ label }}</th>
            <td>{{ data.scoring[key].played }}</td>
            <td>{{ format(data.scoring[key].forPerGame) }}</td>
            <td>{{ format(data.scoring[key].againstPerGame) }}</td>
          </tr></tbody>
        </table>
      </div>
      <p class="score-note">{{ t('ui.teamStatsPlayedScoreNote') }}</p>
      <div class="streaks">
        <p v-if="data.streaks.current">
          <strong>{{ t('ui.teamStatsCurrent') }}</strong>:
          {{ labels[data.streaks.current.outcome]() }} · {{ data.streaks.current.length }}
        </p>
        <p><strong>{{ t('ui.teamStatsLongestWin') }}</strong>: {{ data.streaks.longest.win }}</p>
        <p><strong>{{ t('ui.teamStatsLongestLoss') }}</strong>: {{ data.streaks.longest.loss }}</p>
      </div>
      <h4>{{ t('ui.teamStatsForm') }}</h4>
      <div class="form">
        <IonChip v-for="game in data.recent" :key="game.gameId" :color="tone(game.outcome)"
          :aria-label="labels[game.outcome]() + ': ' + d(new Date(game.startsAt), 'short')"
          :title="labels[game.outcome]() + ': ' + d(new Date(game.startsAt), 'short')">
          {{ short[game.outcome]() }}
        </IonChip>
      </div>
      </div>
      <div class="dashboard-chart" :aria-busy="playerBusy" aria-live="polite">
        <div class="chart-title"><h4>{{ chartTitle }}</h4></div>
        <IonSpinner v-if="playerBusy || rosterBusy" name="crescent" />
        <p v-else-if="mode === 'players' && !player" class="empty">{{ t('ui.noRoster') }}</p>
        <p v-else-if="playerFailed" class="notice danger" role="alert">{{ t('ui.teamStatsFailed') }}</p>
        <p v-else-if="!hasValues" class="empty">{{ t('ui.teamStatsNoPoints') }}</p>
        <template v-else>
          <svg class="result-graph" viewBox="0 0 560 180" role="img" :aria-label="chartTitle">
            <line v-for="tick in ticks" :key="tick" class="grid-line" x1="42" x2="545" :y1="y(tick)" :y2="y(tick)" />
            <text v-for="tick in ticks" :key="'value-' + tick" class="axis-tick" x="36" :y="y(tick) + 4">{{ format(tick) }}</text>
            <g v-for="line in sets" :key="line.key" :class="'line-' + line.key">
              <path :d="pathOf(line.values)" />
              <template v-for="(value, index) in line.values" :key="index">
                <circle v-if="value !== null" :cx="x(index)" :cy="y(value)" r="3.1">
                  <title>{{ d(new Date(dates[index]), 'short') }}: {{ line.name }} {{ format(value) }}</title>
                </circle>
              </template>
            </g>
          </svg>
          <div class="chart-legend">
            <span v-for="line in sets" :key="line.key" :class="'line-' + line.key">{{ line.name }}</span>
          </div>
          <div v-if="dates.length" class="chart-date">
            <span>{{ d(new Date(dates[0]), 'short') }}</span>
            <span v-if="dates.length > 1">{{ d(new Date(dates[dates.length - 1]), 'short') }}</span>
          </div>
        </template>
      </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.team-statistics { margin: 0.5rem 0 1rem; padding-bottom: 1rem; border-bottom: 1px solid var(--ion-color-light-shade); }
.dashboard-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: 1.5rem; min-height: min(44svh, 26rem); }
@media (max-width: 850px) { .dashboard-grid { grid-template-columns: 1fr; gap: .75rem; min-height: 0; } }
.chart-title, .chart-legend, .chart-date { display: flex; justify-content: space-between; gap: .4rem; align-items: center; }
.chart-title h4 { margin: 0; }
.players-graph { min-height: clamp(11rem, 41svh, 29rem); }
.players-graph .result-graph { height: clamp(8.5rem, 32svh, 23rem); }
.players-graph .chart-title { margin-bottom: .5rem; }
.chart-legend { flex-wrap: wrap; justify-content: flex-start; font-size: .86em; }
.chart-legend span::before { content: ''; display: inline-block; width: .7em; height: .7em; margin-inline-end: .3em; border-radius: 50%; background: var(--series-color); }
.chart-date { font-size: .8em; }
.result-graph { display: block; width: 100%; min-height: 9rem; }
.grid-line { stroke: var(--ion-color-light-shade); stroke-width: 1; }
.axis-tick { fill: currentColor; font-size: 10px; text-anchor: end; }
.result-graph path { fill: none; stroke: var(--series-color); stroke-width: 2.5; }
.result-graph circle { fill: var(--series-color); }
.line-for, .line-player { --series-color: var(--ion-color-primary); }
.line-against { --series-color: #5875ae; }
.stats-table { overflow-x: auto; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { border-bottom: 1px solid var(--ion-color-light-shade); padding: .45rem .25rem; overflow-wrap: anywhere; }
th { text-align: left; }
th:not(:first-child), td { text-align: right; font-variant-numeric: tabular-nums; }
th[scope='row'] { white-space: nowrap; }
.score-help {
  display: inline-flex;
  align-items: center;
  gap: .2rem;
  min-height: 2rem;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.score-help:focus-visible { outline-offset: 2px; }
.score-help-popover { --width: min(16rem, calc(100vw - 2rem)); }
.score-help-popover p { margin: 0; padding: .75rem; text-align: start; font-weight: normal; }
.score-note { font-size: .9em; }
.streaks { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; }
.streaks p { margin: .4rem 0; }
.form { display: flex; flex-wrap: wrap; }
</style>
