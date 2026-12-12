<script setup lang="ts">
import type { StatMetric } from '../services/gameStatsApi.js';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import type { ComposeOption } from 'echarts/core';
import { BarChart, LineChart, type BarSeriesOption, type LineSeriesOption } from 'echarts/charts';
import {
  DataZoomComponent, GridComponent, LegendComponent, LegendScrollComponent, TooltipComponent,
  type DataZoomComponentOption, type GridComponentOption,
  type LegendComponentOption, type TooltipComponentOption,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

const props = defineProps<{
  title: string;
  dates: string[];
  opponents?: string[] | undefined;
  lossColor?: string | undefined;
  series: { key: string; name: string; unit?: StatMetric['unit']; values: (number | null)[]; color: string }[];
}>();
const { d, locale } = useI18n({ useScope: 'global' });
use([SVGRenderer, BarChart, LineChart, GridComponent, LegendComponent, LegendScrollComponent, TooltipComponent, DataZoomComponent]);

type Options = ComposeOption<LineSeriesOption | BarSeriesOption | GridComponentOption | LegendComponentOption |
  TooltipComponentOption | DataZoomComponentOption>;
const chart = ref<InstanceType<typeof VChart>>();
const mobileViewport = window.matchMedia('(max-width: 767px), (pointer: coarse)');
const mobile = ref(mobileViewport.matches);
const syncViewport = () => { mobile.value = mobileViewport.matches; };
onMounted(() => mobileViewport.addEventListener('change', syncViewport));
onUnmounted(() => mobileViewport.removeEventListener('change', syncViewport));
const swipeLegend = computed(() => mobile.value && Boolean(props.opponents) && props.series.length > 1);
const selected = ref<Record<string, boolean>>({});
function updateSelection(event: { selected: Record<string, boolean> }) {
  selected.value = event.selected;
}
function toggleMetric(key: string) {
  chart.value?.dispatchAction({ type: 'legendToggleSelect', name: key });
}

const options = computed<Options>(() => {
  const dates = props.dates.map((value) => d(new Date(value), 'short'));
  const dateLabel = (index: unknown) => dates[Number(index)] ?? '';
  const showZoom = dates.length > 10;
  const showLegend = props.series.length > 1 && !swipeLegend.value;
  const numbers = new Intl.NumberFormat(locale.value, { signDisplay: props.lossColor ? 'exceptZero' : 'auto' });
  const playerChart = Boolean(props.opponents);
  const axisGroup = (unit?: StatMetric['unit']) => unit === 'minutes' || unit === 'percent' ? unit : 'value';
  const groups = (['value', 'minutes', 'percent'] as const).filter((group) =>
    props.series.some((line) => axisGroup(line.unit) === group));
  const units = { value: '', minutes: ' min', percent: ' %' };
  return {
    animation: false,
    textStyle: { fontFamily: 'inherit' },
    grid: { left: 42, right: groups.length > 1 ? 53 + (groups.length - 2) * 44 : 18, top: 12, bottom: 28 + (showLegend ? 28 : 0) + (showZoom ? 32 : 0) },
    tooltip: { trigger: 'axis', confine: true,
      ...(playerChart ? { formatter: (params) => {
        const rows = Array.isArray(params) ? params : [params];
        const index = rows[0]?.dataIndex ?? 0;
        const box = document.createElement('div');
        const heading = document.createElement('strong');
        heading.textContent = props.opponents?.[index] || dateLabel(index);
        box.append(heading);
        for (const row of rows) {
          const metric = props.series.find((line) => line.key === row.seriesId);
          if (!metric) continue;
          const entry = document.createElement('div');
          entry.style.borderInlineStart = '3px solid ' + metric.color;
          entry.style.paddingInlineStart = '6px';
          const value = metric.values[index];
          entry.textContent = metric.name + ': ' + (typeof value === 'number'
            ? numbers.format(value) + units[axisGroup(metric.unit)] : '—');
          box.append(entry);
        }
        return box;
      } } : {}),
      valueFormatter: (value) => typeof value === 'number' ? numbers.format(value) : '—' },
    legend: { type: playerChart ? 'scroll' : 'plain', show: showLegend, bottom: 0,
      data: props.series.map((line) => playerChart ? line.key : line.name),
      formatter: (key: string) => playerChart ? props.series.find((line) => line.key === key)?.name ?? key : key },
    xAxis: { type: 'category', data: dates.map((_, index) => String(index)),
      axisLabel: { formatter: dateLabel, hideOverlap: true },
      axisLine: { onZero: true, show: true },
      axisPointer: { label: { formatter: ({ value }) => dateLabel(value) } } },
    yAxis: groups.map((group, index) => ({
      type: 'value', min: props.lossColor ? undefined : 0, max: group === 'percent' ? 100 : undefined,
      minInterval: group === 'value' && props.series.some((line) => line.unit === 'number') ? undefined : 1,
      splitNumber: 4, position: index ? 'right' : 'left', offset: index > 1 ? 44 : 0,
      splitLine: { show: index === 0 }, axisLabel: { formatter: (value: number) => numbers.format(value) + units[group] },
    })),
    dataZoom: showZoom ? [{ type: 'slider', xAxisIndex: 0, height: 18, bottom: showLegend ? 30 : 4,
      startValue: dates.length - 10, endValue: dates.length - 1, labelFormatter: dateLabel }] : [],
    series: props.series.map((line): BarSeriesOption | LineSeriesOption => {
      if (props.lossColor) {
        return {
          id: line.key, name: line.name, type: 'bar', barMaxWidth: 44,
          data: line.values.map((value) => value === null ? '-' : {
            value, itemStyle: { color: value < 0 ? props.lossColor : line.color },
            label: { show: value === 0, formatter: '0', position: 'top', color: '#5e6074' },
          }),
        };
      }
      return {
        id: line.key, name: playerChart ? line.key : line.name, type: 'line',
        yAxisIndex: groups.indexOf(axisGroup(line.unit)), data: line.values.map((value) => value ?? '-'),
        itemStyle: { color: line.color }, lineStyle: { width: 2.5 },
        symbol: 'circle', symbolSize: 7, showAllSymbol: true, connectNulls: false,
      };
    }),
  };
});
</script>

<template>
  <VChart ref="chart" class="game-trend" @legendselectchanged="updateSelection" :option="options" :init-options="{ renderer: 'svg' }"
    autoresize role="img" :aria-label="title" />
  <div v-if="swipeLegend" class="metric-legend" role="group" :aria-label="title">
    <button v-for="line in series" :key="line.key" type="button"
      :aria-pressed="selected[line.key] !== false" @click="toggleMetric(line.key)">
      <span class="metric-swatch" :style="{ backgroundColor: line.color }" aria-hidden="true"></span>
      {{ line.name }}
    </button>
  </div>
</template>

<style scoped>
.game-trend { width: 100%; height: clamp(13rem, 34svh, 21rem); }
.metric-legend {
  display: flex;
  gap: .25rem;
  max-inline-size: 100%;
  min-inline-size: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
.metric-legend button {
  display: inline-flex;
  align-items: center;
  gap: .375rem;
  flex: none;
  min-height: 44px;
  padding: .25rem .5rem;
  background: transparent;
  color: inherit;
  font: inherit;
  white-space: nowrap;
}
.metric-swatch { width: .7rem; height: .7rem; border-radius: 50%; }
.metric-legend button[aria-pressed="false"] { opacity: .65; text-decoration: line-through; }
</style>
