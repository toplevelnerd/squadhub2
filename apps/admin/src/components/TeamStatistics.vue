<script setup lang="ts">
import { IonChip, IonIcon, IonPopover, IonSpinner } from '@ionic/vue';
import { informationCircleOutline, statsChartOutline, trendingUpOutline } from 'ionicons/icons';
import { computed, ref, useId, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type TeamResultsSummary } from '../services/gamesApi.js';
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
const hasResults = computed(() => (data.value?.scoring.overall.played ?? 0) > 0);
const chartBusy = computed(() => busy.value || props.rosterBusy || playerBusy.value);
const emptyMessage = computed(() => {
  if (!props.seasonId) return 'ui.teamStatsNoSeasons';
  if (props.mode === 'dashboard' && !hasResults.value) return 'ui.teamStatsEmpty';
  if (props.mode === 'players' && !props.player) return 'ui.noRoster';
  return 'ui.teamStatsNoPoints';
});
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
const averageFormatter = computed(() => new Intl.NumberFormat(locale.value, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
}));
function format(value: number | null) {
  return value === null ? '—' : formatter.value.format(value);
}
function formatAverage(value: number | null) {
  return value === null ? '—' : averageFormatter.value.format(value);
}
watch(() => [props.teamId, props.seasonId, props.mode, props.scope] as const, async ([team, season, mode, scope], _old, onCleanup) => {
  busy.value = mode === 'dashboard' && Boolean(season);
  failed.value = false;
  data.value = null;
  if (mode !== 'dashboard' || !season) return;
  let valid = true;
  onCleanup(() => { valid = false; });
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
  playerBusy.value = Boolean(season && id);
  playerFailed.value = false;
  playerSeries.value = [];
  playerMetric.value = undefined;
  if (!season || !id) return;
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
const graph = useTemplateRef<SVGSVGElement>('graph');
const graphSize = ref({ width: 560, height: 180 });
watch(graph, (element, _old, onCleanup) => {
  if (!element) return;
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (width > 0 && height > 0) graphSize.value = { width, height };
  });
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});
const plotLeft = 42;
const plotRight = computed(() => graphSize.value.width - 8);
const x = (index: number) => dates.value.length > 1
  ? plotLeft + index * (plotRight.value - plotLeft) / (dates.value.length - 1)
  : (plotLeft + plotRight.value) / 2;
const y = (value: number) => graphSize.value.height - 12 - value * (graphSize.value.height - 24) / ceiling.value;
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
  <section class="team-statistics" :class="{ 'team-statistics-split': mode === 'dashboard' && hasResults }">
    <div class="stats-panel stats-chart" :class="{ 'stats-panel-secondary': mode === 'players' }"
      :aria-busy="chartBusy" aria-live="polite">
      <div class="chart-heading">
        <span class="chart-icon"><IonIcon :icon="trendingUpOutline" aria-hidden="true" /></span>
        <h4>{{ chartTitle }}</h4>
      </div>
      <div v-if="chartBusy" class="chart-state">
        <IonSpinner name="crescent" />
      </div>
      <div v-else-if="failed || playerFailed" class="chart-state">
        <p class="notice danger" role="alert">{{ t('ui.teamStatsFailed') }}</p>
      </div>
      <div v-else-if="!hasValues || (mode === 'dashboard' && !hasResults)" class="chart-state">
        <IonIcon :icon="statsChartOutline" aria-hidden="true" />
        <p>{{ t(emptyMessage) }}</p>
      </div>
      <div v-else class="chart-plot">
        <svg ref="graph" class="result-graph" :viewBox="`0 0 ${graphSize.width} ${graphSize.height}`" role="img" :aria-label="chartTitle">
          <line v-for="tick in ticks" :key="tick" class="grid-line" :x1="plotLeft" :x2="plotRight" :y1="y(tick)" :y2="y(tick)" />
          <text v-for="tick in ticks" :key="'value-' + tick" class="axis-tick" :x="plotLeft - 6" :y="y(tick) + 4">{{ format(tick) }}</text>
          <g v-for="line in sets" :key="line.key" :class="'line-' + line.key">
            <path :d="pathOf(line.values)" />
            <template v-for="(value, index) in line.values" :key="index">
              <circle v-if="value !== null" :cx="x(index)" :cy="y(value)" r="3.5">
                <title>{{ d(new Date(dates[index]), 'short') }}: {{ line.name }} {{ format(value) }}</title>
              </circle>
            </template>
          </g>
        </svg>
        <div v-if="dates.length" class="chart-date">
          <span>{{ d(new Date(dates[0]), 'short') }}</span>
          <span v-if="dates.length > 1">{{ d(new Date(dates[dates.length - 1]), 'short') }}</span>
        </div>
        <div v-if="sets.length > 1" class="chart-legend">
          <span v-for="line in sets" :key="line.key" :class="'line-' + line.key">{{ line.name }}</span>
        </div>
      </div>
    </div>

    <div v-if="mode === 'dashboard' && data && hasResults" class="stats-panel stats-panel-secondary team-kpis">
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
            <td>{{ formatAverage(data.scoring[key].forPerGame) }}</td>
            <td>{{ formatAverage(data.scoring[key].againstPerGame) }}</td>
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
      <div v-if="data.recent.length" class="recent-form">
        <h4>{{ t('ui.teamStatsForm') }}</h4>
        <div class="form">
          <IonChip v-for="game in data.recent" :key="game.gameId" :class="'outcome-' + game.outcome" :color="game.outcome === 'draw' ? 'medium' : undefined"
            :aria-label="labels[game.outcome]() + ': ' + d(new Date(game.startsAt), 'short')"
            :title="labels[game.outcome]() + ': ' + d(new Date(game.startsAt), 'short')">
            {{ short[game.outcome]() }}
          </IonChip>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.team-statistics {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  margin-block-end: 1rem;
}
@container team-stats (min-width: 52rem) {
  .team-statistics-split { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
}
.stats-chart { display: flex; flex-direction: column; min-block-size: clamp(14rem, 38svh, 24rem); }
.chart-heading { display: flex; align-items: center; gap: .65rem; }
.chart-heading h4 { margin: 0; font-size: 1rem; font-weight: 750; overflow-wrap: anywhere; }
.chart-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border-radius: .65rem;
  background: var(--stats-wash);
  color: var(--stats-accent);
}
.chart-state {
  display: grid;
  flex: 1;
  align-content: center;
  justify-items: center;
  gap: .65rem;
  padding: 1rem;
  color: var(--sh-muted);
  text-align: center;
}
.chart-state > ion-icon { font-size: 1.75rem; color: var(--stats-accent); }
.chart-state p { margin: 0; font-size: .9rem; }
.chart-plot { display: flex; flex: 1; flex-direction: column; justify-content: center; gap: .35rem; }
.result-graph { display: block; width: 100%; height: clamp(9rem, 27svh, 18rem); }
.chart-date { display: flex; justify-content: space-between; gap: .5rem; color: var(--sh-muted); font-size: .75rem; }
.chart-legend { display: flex; flex-wrap: wrap; gap: .4rem 1rem; font-size: .82rem; padding-block-start: .45rem; }
.chart-legend span { display: inline-flex; align-items: center; gap: .35rem; }
.chart-legend span::before { content: ''; width: .95rem; border-top: 2px solid var(--series-color); }
.grid-line { stroke: color-mix(in srgb, var(--sh-mauve) 48%, var(--sh-surface)); stroke-width: 1; }
.axis-tick { fill: var(--sh-muted); font-size: 11px; text-anchor: end; }
.result-graph path { fill: none; stroke: var(--series-color); stroke-width: 2.5; stroke-linecap: round; }
.result-graph circle { fill: var(--series-color); }
.line-for, .outcome-win { --series-color: #34846a; }
.line-against, .outcome-loss { --series-color: #cd5b68; }
.line-player { --series-color: var(--stats-accent); }
.stats-table { overflow-x: auto; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { border-bottom: 1px solid var(--sh-line); padding: .45rem .25rem; overflow-wrap: anywhere; }
thead th {
  background: color-mix(in srgb, var(--sh-mauve) 16%, var(--sh-surface));
  color: var(--sh-muted);
  font-size: .82rem;
}
thead th:first-child { border-start-start-radius: .45rem; }
thead th:last-child { border-start-end-radius: .45rem; }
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
.score-note { margin: .55rem 0 .8rem; color: var(--sh-muted); font-size: .8rem; }
.streaks, .recent-form {
  padding: .7rem .8rem;
  border-radius: .65rem;
  background: color-mix(in srgb, var(--group-color) 17%, var(--sh-surface));
}
.streaks { --group-color: var(--sh-turquoise); display: grid; gap: .38rem; }
.streaks p { margin: 0; font-size: .85rem; }
.recent-form {
  --group-color: var(--sh-yellow);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .4rem .65rem;
  margin-block-start: .5rem;
}
.recent-form h4 { margin: 0; font-size: .85rem; font-weight: 700; }
.form { display: flex; flex-wrap: wrap; gap: .25rem; }
.form ion-chip { margin: 0; }
.form .outcome-win, .form .outcome-loss {
  --background: var(--series-color);
  --color: #000;
}
</style>
