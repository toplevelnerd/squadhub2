<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { Game } from '../services/gamesApi.js';
import ClubListLogo from './ClubListLogo.vue';

defineProps<{ game: Game }>();
const { d } = useI18n({ useScope: 'global' });
</script>

<template>
  <header class="matchup">
    <div class="game-meta">
      <span class="league" :title="game.competitionName">{{ game.competitionName }}</span>
      <span class="season">{{ game.seasonLabel }}</span>
    </div>
    <h3 class="teams">
      <span v-for="side in (['homeTeam', 'awayTeam'] as const)" :key="side" class="team">
        <ClubListLogo :name="game[side].name" :logo-url="game[side].logoUrl" />
        <span>{{ game[side].name }}</span>
      </span>
    </h3>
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
  gap: 1rem;
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.3;
}
.team { display: grid; justify-items: center; align-content: start; gap: 0.4rem; text-align: center; overflow-wrap: anywhere; }
time { text-align: center; }
</style>
