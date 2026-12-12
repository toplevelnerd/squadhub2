<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import type { ComposeOption } from 'echarts/core';
import { BarChart, LineChart, type BarSeriesOption, type LineSeriesOption } from 'echarts/charts';
import {
  DataZoomComponent, GridComponent, LegendComponent, TooltipComponent,
  type DataZoomComponentOption, type GridComponentOption,
  type LegendComponentOption, type TooltipComponentOption,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

const props = defineProps<{
  title: string;
  dates: string[];
  lossColor?: string;
  series: { key: string; name: string; values: (number | null)[]; color: string }[];
}>();
const { d, locale } = useI18n({ useScope: 'global' });
use([SVGRenderer, BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, DataZoomComponent]);

type Options = ComposeOption<LineSeriesOption | BarSeriesOption | GridComponentOption | LegendComponentOption |
  TooltipComponentOption | DataZoomComponentOption>;
const options = computed<Options>(() => {
  const dates = props.dates.map((value) => d(new Date(value), 'short'));
  const dateLabel = (index: unknown) => dates[Number(index)] ?? '';
  const showZoom = dates.length > 10;
  const showLegend = props.series.length > 1;
  const numbers = new Intl.NumberFormat(locale.value, { signDisplay: props.lossColor ? 'exceptZero' : 'auto' });
  return {
    animation: false,
    textStyle: { fontFamily: 'inherit' },
    grid: { left: 42, right: 18, top: 12, bottom: 28 + (showLegend ? 28 : 0) + (showZoom ? 32 : 0) },
    tooltip: { trigger: 'axis', confine: true,
      valueFormatter: (value) => typeof value === 'number' ? numbers.format(value) : '—' },
    legend: { show: showLegend, bottom: 0, data: props.series.map((line) => line.name) },
    xAxis: { type: 'category', data: dates.map((_, index) => String(index)),
      axisLabel: { formatter: dateLabel, hideOverlap: true },
      axisLine: { onZero: true, show: true },
      axisPointer: { label: { formatter: ({ value }) => dateLabel(value) } } },
    yAxis: { type: 'value', min: props.lossColor ? undefined : 0, minInterval: 1, splitNumber: 4 },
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
        id: line.key, name: line.name, type: 'line', data: line.values.map((value) => value ?? '-'),
        itemStyle: { color: line.color }, lineStyle: { width: 2.5 },
        symbol: 'circle', symbolSize: 7, showAllSymbol: true, connectNulls: false,
      };
    }),
  };
});
</script>

<template>
  <VChart class="game-trend" :option="options" :init-options="{ renderer: 'svg' }"
    autoresize role="img" :aria-label="title" />
</template>

<style scoped>
.game-trend { width: 100%; height: clamp(13rem, 34svh, 21rem); }
</style>
