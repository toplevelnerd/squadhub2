<script setup lang="ts">
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonSpinner,
  IonChip, IonNote,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Team } from '../services/catalogApi.js';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Competition, type CompetitionEntry, type Season } from '../services/gamesApi.js';

const props = defineProps<{
  clubId: string;
  sportCode: string;
  sportTypeId: string;
  teams: Team[];
}>();

const seasons = ref<Season[]>([]);
const editions = ref<Competition[]>([]);
const entries = ref<CompetitionEntry[]>([]);
const selection = ref('');
const selectedEdition = ref('');
const saving = ref(false);
const error = ref('');
const loading = ref(false);
const newSeason = reactive({ code: '', label: '', startsOn: '', endsOn: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
const newPhase = reactive({ code: 'regular' as 'pre' | 'regular' | 'post',
  startsOn: '', endsOn: '' });
const newCompetition = reactive({ name: '', kind: 'league' as Competition['kind'] });
const editionDraft = reactive({ competitionId: '', name: '' });
const entryTeamId = ref('');
const canManageGlobal = computed(() => Boolean(authProfile.value?.systemAdmin));
const canRegister = computed(() =>
  canManageGlobal.value || authProfile.value?.clubRoles.some(
    (role) => role.clubId === props.clubId && role.role === 'manager'));
const competitionOptions = computed(() =>
  [...new Map(editions.value.map((edition) => [edition.id, edition])).values()]);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, c] = await Promise.all([
      gamesApi.listSeasons(props.sportCode),
      gamesApi.listCompetitions(),
    ]);
    seasons.value = s.items;
    editions.value = c.items.filter((item) => item.sportCode === props.sportCode);
    if (!selection.value || !s.items.some((season) => season.id === selection.value)) {
      selection.value = s.items[0]?.id ?? '';
    }
    if (!selectedEdition.value || !editions.value.some(
      (edition) => edition.competitionSeasonId === selectedEdition.value)) {
      selectedEdition.value = editions.value.find(
        (edition) => edition.seasonId === selection.value)?.competitionSeasonId ?? '';
    }
    await loadEntries();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Wettbewerbe konnten nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}

async function loadEntries() {
  entries.value = [];
  if (!selectedEdition.value) return;
  const id = selectedEdition.value;
  const response = await gamesApi.listEntries(id, props.clubId);
  if (selectedEdition.value === id) entries.value = response.items;
}
watch(() => selectedEdition.value, () => void loadEntries());
watch(() => [props.clubId, props.sportCode, props.sportTypeId], () => void load());
onMounted(() => void load());

async function execute(action: () => Promise<unknown>) {
  saving.value = true;
  error.value = '';
  try {
    await action();
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Änderung konnte nicht gespeichert werden.';
  } finally {
    saving.value = false;
  }
}
function createSeason() {
  if (!canManageGlobal.value || !newSeason.code || !newSeason.label ||
    !newSeason.startsOn || !newSeason.endsOn) return;
  void execute(async () => {
    const saved = await gamesApi.createSeason(props.sportTypeId,
      newSeason.code, newSeason.label, newSeason.startsOn, newSeason.endsOn, newSeason.timezone);
    selection.value = saved.id;
    newSeason.code = '';
    newSeason.label = '';
  });
}
function addPhase() {
  if (!canManageGlobal.value || !selection.value ||
    !newPhase.startsOn || !newPhase.endsOn) return;
  void execute(async () => {
    await gamesApi.addPhase(selection.value, newPhase.code, newPhase.startsOn, newPhase.endsOn);
    newPhase.startsOn = '';
    newPhase.endsOn = '';
  });
}
function createCompetition() {
  if (!canManageGlobal.value || !newCompetition.name) return;
  void execute(async () => {
    const saved = await gamesApi.createCompetition(
      props.sportTypeId, newCompetition.name, newCompetition.kind);
    editionDraft.competitionId = saved.id;
    newCompetition.name = '';
  });
}
function createEdition() {
  if (!canManageGlobal.value || !editionDraft.competitionId || !selection.value) return;
  void execute(async () => {
    const saved = await gamesApi.addEdition(
      editionDraft.competitionId, selection.value, editionDraft.name.trim() || null);
    selectedEdition.value = saved.id;
    editionDraft.name = '';
  });
}
function registerTeam() {
  if (!canRegister.value || !selectedEdition.value || !entryTeamId.value) return;
  void execute(() => gamesApi.registerTeam(selectedEdition.value, entryTeamId.value));
}
</script>

<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" name="crescent" />
    <IonItem>
      <IonSelect label="Saison" label-placement="stacked"
        :value="selection" @ionChange="selection = String($event.detail.value ?? '')">
        <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
          {{ season.label }} ({{ season.startsOn }} – {{ season.endsOn }})
        </IonSelectOption>
      </IonSelect>
    </IonItem>
    <IonCard v-if="canManageGlobal">
      <IonCardHeader><IonCardTitle>Saison anlegen</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonList>
          <IonItem><IonInput label="Saisoncode" label-placement="stacked" :value="newSeason.code"
            placeholder="2026-27" @ionInput="newSeason.code = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Bezeichnung" label-placement="stacked" :value="newSeason.label"
            placeholder="2026/27" @ionInput="newSeason.label = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Beginn (inklusive)" label-placement="stacked" type="date"
            :value="newSeason.startsOn" @ionInput="newSeason.startsOn = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Ende (exklusiv)" label-placement="stacked" type="date"
            :value="newSeason.endsOn" @ionInput="newSeason.endsOn = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Zeitzone" label-placement="stacked" :value="newSeason.timezone"
            @ionInput="newSeason.timezone = String($event.detail.value ?? '')" /></IonItem>
        </IonList>
        <IonButton :disabled="saving || !newSeason.code || !newSeason.label ||
          !newSeason.startsOn || !newSeason.endsOn" @click="createSeason">Saison speichern</IonButton>
      </IonCardContent>
    </IonCard>

    <IonCard v-if="canManageGlobal && selection">
      <IonCardHeader><IonCardTitle>Saisonphase</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonNote>Pre-, Regular- und Postseason dürfen sich nicht überlappen.</IonNote>
        <IonList>
          <IonItem><IonSelect label="Phase" label-placement="stacked" :value="newPhase.code"
            @ionChange="newPhase.code = $event.detail.value">
            <IonSelectOption value="pre">Vorsaison</IonSelectOption>
            <IonSelectOption value="regular">Hauptsaison</IonSelectOption>
            <IonSelectOption value="post">Nachsaison</IonSelectOption>
          </IonSelect></IonItem>
          <IonItem><IonInput label="Beginn" type="date" :value="newPhase.startsOn"
            @ionInput="newPhase.startsOn = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Ende (exklusiv)" type="date" :value="newPhase.endsOn"
            @ionInput="newPhase.endsOn = String($event.detail.value ?? '')" /></IonItem>
        </IonList>
        <IonButton :disabled="saving || !newPhase.startsOn || !newPhase.endsOn"
          @click="addPhase">Phase speichern</IonButton>
      </IonCardContent>
    </IonCard>

    <IonCard v-if="canManageGlobal">
      <IonCardHeader><IonCardTitle>Wettbewerb und Austragung</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonList>
          <IonItem><IonInput label="Wettbewerbsname" label-placement="stacked"
            :value="newCompetition.name"
            @ionInput="newCompetition.name = String($event.detail.value ?? '')" /></IonItem>
          <IonItem>
            <IonSelect label="Typ" label-placement="stacked" :value="newCompetition.kind"
              @ionChange="newCompetition.kind = $event.detail.value">
              <IonSelectOption value="league">Liga</IonSelectOption>
              <IonSelectOption value="cup">Cup</IonSelectOption>
              <IonSelectOption value="tournament">Turnier</IonSelectOption>
              <IonSelectOption value="friendly">Freundschaftsspiel</IonSelectOption>
            </IonSelect>
          </IonItem>
        </IonList>
        <IonButton :disabled="saving || !newCompetition.name" @click="createCompetition">
          Wettbewerb anlegen
        </IonButton>
        <IonList>
          <IonItem>
            <IonSelect label="Wettbewerb" label-placement="stacked"
              :value="editionDraft.competitionId"
              @ionChange="editionDraft.competitionId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="competition in competitionOptions"
                :key="competition.id" :value="competition.id">
                {{ competition.name }}
              </IonSelectOption>

            </IonSelect>
          </IonItem>
          <IonItem><IonInput label="Edition (optional)" label-placement="stacked"
            :value="editionDraft.name"
            @ionInput="editionDraft.name = String($event.detail.value ?? '')" /></IonItem>
        </IonList>
        <IonButton :disabled="saving || !selection || !editionDraft.competitionId"
          @click="createEdition">Austragung für Saison erstellen</IonButton>
      </IonCardContent>
    </IonCard>

    <IonCard>
      <IonCardHeader><IonCardTitle>Team-Meldungen</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem>
          <IonSelect label="Austragung" label-placement="stacked"
            :value="selectedEdition"
            @ionChange="selectedEdition = String($event.detail.value ?? '')">
            <IonSelectOption v-for="edition in editions.filter((e) => e.competitionSeasonId && e.seasonId === selection)"
              :key="edition.competitionSeasonId ?? edition.id" :value="edition.competitionSeasonId">
              {{ edition.editionName }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-for="entry in entries" :key="entry.teamId">
          {{ entry.teamName }} <IonChip slot="end">{{ entry.ageGroupLabel }}</IonChip>
        </IonItem>
        <p v-if="selectedEdition && !entries.length">Noch keine Teams gemeldet.</p>
        <template v-if="canRegister && selectedEdition">
          <IonItem>
            <IonSelect label="Eigenes Team anmelden" label-placement="stacked"
              :value="entryTeamId"
              @ionChange="entryTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">
                {{ team.name }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonButton :disabled="saving || !entryTeamId" @click="registerTeam">
            Team anmelden
          </IonButton>
        </template>
      </IonCardContent>
    </IonCard>
  </div>
</template>
