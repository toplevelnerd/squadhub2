<script setup lang="ts">
import { onMounted, ref } from 'vue';

interface Club {
  id: string;
  name: string;
  shortName: string | null;
  sportCode: string;
  logoUrl: string | null;
  primaryColor: string | null;
}
interface Team {
  id: string;
  ageGroupLabel: string;
  variantCode: string;
  name: string;
  shortName: string;
  logoUrl: string | null;
}
interface ListResponse<T> {
  items: T[];
}

const clubs = ref<Club[]>([]);
const teams = ref<Team[]>([]);
const activeClub = ref<Club | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function getItems<T>(path: string): Promise<T[]> {
  const response = await fetch(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`API returned HTTP ${response.status}`);
  const result = (await response.json()) as ListResponse<T>;
  return result.items;
}

async function loadClubs() {
  loading.value = true;
  error.value = null;
  try {
    clubs.value = await getItems<Club>('/api/v1/clubs?limit=100');
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to load clubs';
  } finally {
    loading.value = false;
  }
}

async function selectClub(club: Club) {
  loading.value = true;
  error.value = null;
  activeClub.value = club;
  try {
    teams.value = await getItems<Team>(`/api/v1/clubs/${club.id}/teams?limit=100`);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to load teams';
  } finally {
    loading.value = false;
  }
}

onMounted(loadClubs);
</script>

<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="wordmark">SquadHub<span>2</span></div>
      <div class="section-label">Administration</div>
      <nav>
        <a href="#clubs" class="active">Clubs & Teams</a>
        <span>Spieler & Kader <small>später</small></span>
        <span>Wettbewerbe <small>später</small></span>
        <span>Spiele <small>später</small></span>
        <span>Einstellungen <small>später</small></span>
      </nav>
    </aside>
    <main>
      <header>
        <div>
          <p class="eyebrow">Datenverwaltung · Grundlage</p>
          <h1>Clubs und Teams</h1>
          <p>Öffentliche Leseansicht für den ersten API-Vertical-Slice.</p>
        </div>
        <span class="status">READ ONLY</span>
      </header>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <div class="content-grid">
        <section class="panel">
          <h2>Clubs</h2>
          <p v-if="loading && !clubs.length">Lade Clubs …</p>
          <p v-if="!loading && !clubs.length && !error">Noch keine Clubs vorhanden.</p>
          <button v-for="club in clubs" :key="club.id" type="button"
            class="club-row" :class="{ selected: activeClub?.id === club.id }"
            @click="selectClub(club)">
            <span class="logo-placeholder">{{ club.shortName || club.name.slice(0, 2) }}</span>
            <span><strong>{{ club.name }}</strong><small>{{ club.sportCode }}</small></span>
          </button>
        </section>
        <section class="panel">
          <h2>{{ activeClub ? activeClub.name + ' · Teams' : 'Teams' }}</h2>
          <p v-if="!activeClub">Club auswählen, um seine Teams zu sehen.</p>
          <p v-else-if="!loading && !teams.length">Keine aktiven Teams angelegt.</p>
          <div v-for="team in teams" :key="team.id" class="team-row">
            <img v-if="team.logoUrl" :src="team.logoUrl" alt="" />
            <span v-else class="logo-placeholder">{{ team.variantCode || 'T' }}</span>
            <span><strong>{{ team.name }}</strong><small>{{ team.shortName }}</small></span>
            <span class="age">{{ team.ageGroupLabel }}</span>
          </div>
        </section>
      </div>
      <footer>Schreibzugriff folgt nach Authentifizierung und zentraler Objektberechtigung.</footer>
    </main>
  </div>
</template>
