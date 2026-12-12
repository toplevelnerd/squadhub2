<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Game, Period } from '../services/gamesApi.js';
import ClubListLogo from './ClubListLogo.vue';

const props = defineProps<{ game: Game; hidePeriods?: boolean }>();
const isLive = computed(() => props.game.status === 'in_progress');
const hasScore = computed(() => props.game.homeScore != null && props.game.awayScore != null);
const { d, t } = useI18n({ useScope: 'global' });

function periodLabel(period: Period) {
  const format = props.game.resultFormat;
  if (period.kind === 'overtime') {
    const number = format?.mode === 'sum' ? period.number - format.regularCount : period.number;
    return t('ui.overtime') + ' ' + number;
  }
  if (period.kind === 'set' || format?.mode === 'sets_won') return t('ui.set') + ' ' + period.number;
  const unit = format?.mode === 'sum' ? format.unit : 'period';
  return t('ui.period_' + unit) + ' ' + period.number;
}
</script>

<template>
  <header class="matchup">
    <div class="game-meta">
      <span class="league" :title="game.competitionName">{{ game.competitionName }}</span>
      <span class="season">{{ game.seasonLabel }}</span>
    </div>
    <div class="teams" :class="{ 'with-score-column': hasScore || isLive }">
      <span v-for="side in (['homeTeam', 'awayTeam'] as const)" :key="side" class="team" :class="side">
        <ClubListLogo :name="game[side].name" :logo-url="game[side].logoUrl" />
        <span>{{ game[side].name }}</span>
      </span>
      <span v-if="isLive" class="live-label">LIVE</span>
      <strong v-if="hasScore" class="score">{{ game.homeScore }} : {{ game.awayScore }}</strong>
    </div>
    <ul v-if="!hidePeriods && game.periods?.length" class="periods">
      <li v-for="period in game.periods" :key="period.number" :aria-label="periodLabel(period) + ' ' + period.homeScore + ':' + period.awayScore">
        <span>{{ period.homeScore }}</span><span>:</span><span>{{ period.awayScore }}</span>
      </li>
    </ul>
    <time :datetime="game.startsAt">{{ d(new Date(game.startsAt), 'short') }}</time>
  </header>
</template>

<style scoped>
.matchup { display: grid; gap: 0.75rem; color: var(--ion-text-color); }
.game-meta { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 0.75rem; }
.league { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.season { text-align: end; }
.teams {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.4rem 0.65rem;
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.3;
}
.teams.with-score-column { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
.team {
  display: grid;
  grid-row: 1 / 3;
  grid-template-rows: subgrid;
  justify-items: center;
  text-align: center;
  overflow-wrap: anywhere;
  font-weight: 600;
}
.homeTeam { grid-column: 1; }
.awayTeam { grid-column: -2; }
.live-label {
  grid-area: 1 / 2;
  place-self: end center;
  color: #176137;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
}
@media (prefers-reduced-motion: no-preference) {
  .live-label { animation: live-pulse 2.4s ease-in-out infinite; }
}
@keyframes live-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.82; }
}
.score {
  grid-area: 2 / 2;
  align-self: start;
  line-height: 1;
  font-size: clamp(1.5rem, 5vw, 2.25rem);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.periods {
  display: grid;
  justify-self: center;
  grid-template-columns: 1fr auto 1fr;
  gap: 0.125rem 0.2em;
  list-style: none;
  padding: 0;
  margin: 0;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.periods li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
.periods li > :first-child { text-align: end; }
.periods li > :last-child { text-align: start; }
time { text-align: center; }
</style>
