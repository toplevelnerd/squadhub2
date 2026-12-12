<script setup lang="ts">
import { IonItem, IonSelect, IonSelectOption, IonSpinner } from '@ionic/vue';
import StatisticsFilters from './StatisticsFilters.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { playersApi, type PlayerStatistics } from '../services/playersApi.js';
import type { StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{ playerId: string; clubId: string; sportCode: string }>();
const { t, locale } = useI18n({ useScope: 'global' });
const seasonId = ref('');
const statisticsScope = ref<StatisticsScope>({});
const statistics = ref<PlayerStatistics | null>(null);
const seasons = ref<PlayerStatistics['seasons']>([]);
const loading = ref(false);
const error = ref('');
const number = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }));
function shown(value: number | null, percent = false) {
  if (value === null) return '—';
  if (percent) {
    return new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(value / 100);
  }
  return number.value.format(value);
}
function chooseSeason(season: string) {
  if (season === seasonId.value) return;
  seasonId.value = season;
  statisticsScope.value = {};
}
watch(() => [props.playerId, props.clubId, seasonId.value, statisticsScope.value] as const,
  async ([playerId, clubId, season, scope], _old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  loading.value = true;
  statistics.value = null;
  error.value = '';
  try {
    const response = await playersApi.statistics(playerId, clubId, season || undefined, scope);
    if (!current) return;
    seasons.value = response.seasons;
    statistics.value = response;
  } catch (cause) {
    if (current) error.value = cause instanceof Error ? cause.message : t('ui.actionFailed');
  } finally { if (current) loading.value = false; }
}, { immediate: true });
</script>

<template>
  <section :aria-busy="loading">
    <IonItem v-if="seasons.length">
      <IonSelect :label="t('ui.season')" :value="seasonId"
        @ionChange="chooseSeason(String($event.detail.value ?? ''))">
        <IonSelectOption value="">{{ t('ui.allSeasons') }}</IonSelectOption>
        <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
          {{ season.label }}
        </IonSelectOption>
      </IonSelect>
    </IonItem>
    <StatisticsFilters :club-id="clubId" v-model="statisticsScope" :season-id="seasonId" :sport-code="sportCode" />
    <IonSpinner v-if="loading" />
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <template v-if="statistics">
      <p>{{ t('ui.playerStatScopeHint') }}</p>
      <p v-if="!statistics.metrics.some((metric) => metric.games > 0)" class="empty">
        {{ t('ui.playerStatNoMeasurements') }}
      </p>
      <div v-if="statistics.metrics.length" class="stat-table">
        <table>
          <thead>
            <tr>
              <th scope="col">{{ t('ui.statMetricLabel') }}</th>
              <th scope="col">{{ t('ui.playerStatMeasuredGames') }}</th>
              <th scope="col">{{ t('ui.playerStatTotal') }}</th>
              <th scope="col">{{ t('ui.playerStatPerGame') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="metric in statistics.metrics" :key="metric.code">
              <th scope="row">
                {{ metric.label }}
                <small>{{ t('ui.statUnit_' + metric.unit) }}</small>
                <small v-if="!metric.enabled">{{ t('ui.playerStatHistorical') }}</small>
              </th>
              <td>{{ shown(metric.games) }}</td>
              <td>{{ shown(metric.total) }}</td>
              <td>{{ shown(metric.average, metric.unit === 'percent') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.stat-table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; text-align: start; }
th, td { padding: 0.55rem; border-bottom: 1px solid var(--ion-color-step-150, #dedede); }
th { text-align: start; }
td { font-variant-numeric: tabular-nums; }
small { display: block; }
</style>
