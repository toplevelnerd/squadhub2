<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { Game } from '../services/gamesApi.js';
import ClubListLogo from './ClubListLogo.vue';

defineProps<{ game: Game }>();
const { d } = useI18n({ useScope: 'global' });
</script>

<template>
  <header class="matchup">
    <p class="league">{{ game.competitionName }}</p>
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
.league { margin: 0; text-align: start; font-weight: 600; }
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
