<script setup lang="ts">
import { IonChip, IonSpinner } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type TeamMatchOutcome, type TeamResultsSummary } from '../services/gamesApi.js';

const props = defineProps<{ teamId: string; seasonId: string }>();
const { t, locale, d } = useI18n({ useScope: 'global' });
const data = ref<TeamResultsSummary | null>(null);
const busy = ref(false);
const failed = ref(false);
const labels = {
  win: () => t('ui.teamStatsWin'), loss: () => t('ui.teamStatsLoss'), draw: () => t('ui.teamStatsDraw'),
};
const short = {
  win: () => t('ui.teamStatsWinShort'), loss: () => t('ui.teamStatsLossShort'), draw: () => t('ui.teamStatsDrawShort'),
};
const rows = ['overall', 'win', 'loss', 'draw'] as const;
const formatter = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }));
function format(value: number | null) {
  return value === null ? '—' : formatter.value.format(value);
}
function tone(outcome: TeamMatchOutcome) {
  return outcome === 'win' ? 'success' : outcome === 'loss' ? 'danger' : 'medium';
}
watch(() => [props.teamId, props.seasonId] as const, async ([team, season], _old, onCleanup) => {
  let valid = true;
  onCleanup(() => { valid = false; });
  busy.value = true;
  failed.value = false;
  data.value = null;
  try {
    const summary = await gamesApi.teamResults(team, season);
    if (valid) data.value = summary;
  } catch {
    if (valid) failed.value = true;
  } finally {
    if (valid) busy.value = false;
  }
}, { immediate: true });
</script>

<template>
  <section class="team-statistics" :aria-busy="busy">
    <h3>{{ t('ui.teamStatsTitle') }}</h3>
    <IonSpinner v-if="busy" name="crescent" />
    <p v-else-if="failed" class="notice danger" role="alert">{{ t('ui.teamStatsFailed') }}</p>
    <p v-else-if="!data?.scoring.overall.played" class="empty">{{ t('ui.teamStatsEmpty') }}</p>
    <template v-else>
      <div class="stats-table">
        <table :aria-label="t('ui.teamStatsTitle')">
          <thead><tr>
            <th scope="col">{{ t('ui.teamStatsOutcome') }}</th>
            <th scope="col">{{ t('ui.teamStatsPlayed') }}</th>
            <th scope="col">{{ t('ui.teamStatsFor') }}</th>
            <th scope="col">{{ t('ui.teamStatsAgainst') }}</th>
          </tr></thead>
          <tbody><tr v-for="row in rows" :key="row">
            <th scope="row">{{ row === 'overall' ? t('ui.teamStatsAll') : labels[row]() }}</th>
            <td>{{ data.scoring[row].played }}</td>
            <td>{{ format(data.scoring[row].forPerGame) }}</td>
            <td>{{ format(data.scoring[row].againstPerGame) }}</td>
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
    </template>
  </section>
</template>

<style scoped>
.team-statistics { margin: 1.25rem 0; padding-bottom: 1rem; border-bottom: 1px solid var(--ion-color-light-shade); }
.stats-table { overflow-x: auto; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { border-bottom: 1px solid var(--ion-color-light-shade); padding: .45rem .25rem; overflow-wrap: anywhere; }
th { text-align: left; }
th:not(:first-child), td { text-align: right; font-variant-numeric: tabular-nums; }
.score-note { font-size: .9em; }
.streaks { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; }
.streaks p { margin: .4rem 0; }
.form { display: flex; flex-wrap: wrap; }
</style>
