<script setup lang="ts">
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
  IonContent, IonModal, IonHeader, IonToolbar, IonTitle, IonButtons,
  IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonToggle,
  IonTextarea, IonNote, IonChip, IonSpinner,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { gamesApi, type Game, type Competition, type CompetitionEntry,
  type GameDraft, type GameStatus, type Season } from '../services/gamesApi.js';
import { authProfile } from '../services/auth.js';

const props = defineProps<{ clubId: string; sportCode: string }>();
const seasons = ref<Season[]>([]);
const editions = ref<Competition[]>([]);
const entries = ref<CompetitionEntry[]>([]);
const games = ref<Game[]>([]);
const selectedSeason = ref('');
const editing = ref<string | null>(null);
const editorOpen = ref(false);
const saving = ref(false);
const loading = ref(false);
const error = ref('');
const localDate = ref('');
const draft = reactive<GameDraft>({
  competitionSeasonId: '', homeTeamId: '', awayTeamId: '',
  startsAt: '', venue: null, status: 'scheduled', homeScore: null,
  awayScore: null, wentOvertime: false, notes: null, published: false, periods: [],
});
const myClubRole = computed(() =>
  authProfile.value?.clubRoles.find((role) => role.clubId === props.clubId)?.role);
const canCreate = computed(() => authProfile.value?.systemAdmin || myClubRole.value === 'manager');
const canEdit = computed(() => canCreate.value || myClubRole.value === 'editor');
const gameEditions = computed(() => editions.value.filter((edition) =>
  edition.competitionSeasonId && (!selectedSeason.value || edition.seasonId === selectedSeason.value),
));
const isVolleyball = computed(() => {
  const selected = editions.value.find((edition) =>
    edition.competitionSeasonId === draft.competitionSeasonId);
  return selected?.sportCode === 'volleyball';
});
const activeGames = computed(() => games.value.filter((game) =>
  !selectedSeason.value || game.seasonId === selectedSeason.value,
));
const statusLabels: Record<GameStatus, string> = {
  scheduled: 'Angesetzt', in_progress: 'Läuft',
  completed: 'Abgeschlossen', cancelled: 'Abgesagt',
};

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, c, g] = await Promise.all([
      gamesApi.listSeasons(props.sportCode),
      gamesApi.listCompetitions(),
      gamesApi.listClubGames(props.clubId),
    ]);
    seasons.value = s.items;
    editions.value = c.items.filter((edition) => edition.sportCode === props.sportCode);
    games.value = g.items;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Spiele konnten nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}
async function loadEntries() {
  entries.value = [];
  if (!draft.competitionSeasonId) return;
  const chosen = draft.competitionSeasonId;
  const result = await gamesApi.listEntries(chosen, props.clubId);
  if (draft.competitionSeasonId === chosen) entries.value = result.items;
}
watch(() => draft.competitionSeasonId, () => void loadEntries());
watch(() => [props.clubId, props.sportCode], () => void load());
onMounted(() => void load());

function resetDraft() {
  Object.assign(draft, {
    competitionSeasonId: gameEditions.value[0]?.competitionSeasonId ?? '',
    homeTeamId: '', awayTeamId: '', startsAt: '', venue: null,
    status: 'scheduled', homeScore: null, awayScore: null,
    wentOvertime: false, notes: null, published: false, periods: [],
  } satisfies GameDraft);
  localDate.value = '';
}
function newGame() {
  if (!canCreate.value) return;
  editing.value = null;
  resetDraft();
  editorOpen.value = true;
}
async function editGame(game: Game) {
  if (!canEdit.value) return;
  saving.value = true;
  try {
    const details = await gamesApi.getGame(game.id);
    editing.value = details.id;
    Object.assign(draft, {
      competitionSeasonId: details.competitionSeasonId,
      homeTeamId: details.homeTeam.id, awayTeamId: details.awayTeam.id,
      startsAt: details.startsAt, venue: details.venue,
      status: details.status, homeScore: details.homeScore,
      awayScore: details.awayScore, wentOvertime: details.wentOvertime,
      notes: details.notes, published: details.published,
      periods: details.periods ?? [],
    } satisfies GameDraft);
    const d = new Date(details.startsAt);
    const timezoneOffset = d.getTimezoneOffset() * 60_000;
    localDate.value = new Date(d.getTime() - timezoneOffset).toISOString().slice(0, 16);
    editorOpen.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Spiel konnte nicht geladen werden.';
  } finally {
    saving.value = false;
  }
}
function changeStatus(status: string) {
  draft.status = status as GameStatus;
  if (status === 'scheduled' || status === 'cancelled') {
    draft.homeScore = null;
    draft.awayScore = null;
    draft.periods = [];
    draft.wentOvertime = false;
  }
}
function changeScore(side: 'homeScore' | 'awayScore', value: unknown) {
  draft[side] = value === '' || value === null || value === undefined ? null : Number(value);
}
function addPeriod() {
  draft.periods.push({
    number: draft.periods.length + 1,
    kind: isVolleyball.value ? 'set' : 'regular',
    homeScore: 0, awayScore: 0,
  });
}
function removePeriod() {
  draft.periods.pop();
}
async function saveGame() {
  if (!draft.competitionSeasonId || !draft.homeTeamId || !draft.awayTeamId ||
      !localDate.value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const startsAt = new Date(localDate.value).toISOString();
    const input: GameDraft = { ...draft, startsAt, periods: draft.periods.map((p) => ({ ...p })) };
    if (editing.value) await gamesApi.updateGame(editing.value, input);
    else await gamesApi.createGame(input);
    editorOpen.value = false;
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Spiel konnte nicht gespeichert werden.';
  } finally {
    saving.value = false;
  }
}
async function deleteGame() {
  if (!editing.value || !window.confirm('Dieses Spiel endgültig löschen?')) return;
  saving.value = true;
  try {
    await gamesApi.deleteGame(editing.value);
    editorOpen.value = false;
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Spiel konnte nicht gelöscht werden.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div class="games-toolbar">
      <IonSelect aria-label="Saison" label="Saison" label-placement="stacked"
        :value="selectedSeason"
        @ionChange="selectedSeason = String($event.detail.value ?? '')">
        <IonSelectOption value="">Alle Saisons</IonSelectOption>
        <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
          {{ season.label }}
        </IonSelectOption>
      </IonSelect>
      <IonButton v-if="canCreate" @click="newGame">Spiel ansetzen</IonButton>
      <IonButton fill="clear" @click="load">Aktualisieren</IonButton>
    </div>
    <IonSpinner v-if="loading" name="crescent" />
    <p v-else-if="!activeGames.length">Keine Spiele vorhanden. Zuerst Teams einer Wettbewerbsedition zuordnen.</p>
    <IonCard v-for="game in activeGames" :key="game.id">
      <IonCardHeader>
        <IonCardTitle>{{ game.homeTeam.name }} – {{ game.awayTeam.name }}</IonCardTitle>
      </IonCardHeader>
      <IonCardContent>
        <p>{{ new Date(game.startsAt).toLocaleString() }} · {{ game.competitionName }} · {{ game.seasonLabel }}</p>
        <IonChip>{{ statusLabels[game.status] }}</IonChip>
        <strong v-if="game.homeScore !== null && game.awayScore !== null">
          {{ game.homeScore }} : {{ game.awayScore }}
        </strong>
        <p v-if="game.venue">{{ game.venue }}</p>
        <IonButton v-if="canEdit" fill="outline" size="small" @click="editGame(game)">Bearbeiten</IonButton>
      </IonCardContent>
    </IonCard>

    <IonModal :is-open="editorOpen" @didDismiss="editorOpen = false">
      <IonHeader>
        <IonToolbar>
          <IonTitle>{{ editing ? 'Spiel bearbeiten' : 'Spiel ansetzen' }}</IonTitle>
          <IonButtons slot="end">
            <IonButton @click="editorOpen = false">Schließen</IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent class="ion-padding">
        <IonList>
          <IonItem>
            <IonSelect label="Wettbewerbsedition" label-placement="stacked"
              :value="draft.competitionSeasonId"
              @ionChange="draft.competitionSeasonId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="edition in gameEditions"
                :key="edition.competitionSeasonId ?? edition.id" :value="edition.competitionSeasonId">
                {{ edition.editionName }} · {{ seasons.find((s) => s.id === edition.seasonId)?.label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonSelect label="Heimteam" label-placement="stacked" :value="draft.homeTeamId"
              @ionChange="draft.homeTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="entry in entries" :key="entry.teamId" :value="entry.teamId">
                {{ entry.teamName }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonSelect label="Gastteam" label-placement="stacked" :value="draft.awayTeamId"
              @ionChange="draft.awayTeamId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="entry in entries" :key="entry.teamId" :value="entry.teamId">
                {{ entry.teamName }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonInput type="datetime-local" label="Spielbeginn" label-placement="stacked"
              :value="localDate" @ionInput="localDate = String($event.detail.value ?? '')" />
          </IonItem>
          <IonItem>
            <IonInput label="Spielort" label-placement="stacked"
              :value="draft.venue ?? ''" @ionInput="draft.venue = String($event.detail.value ?? '') || null" />
          </IonItem>
          <IonItem>
            <IonSelect label="Status" label-placement="stacked" :value="draft.status"
              @ionChange="changeStatus(String($event.detail.value))">
              <IonSelectOption v-for="(label, code) in statusLabels" :key="code" :value="code">
                {{ label }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <template v-if="draft.status === 'completed' || draft.status === 'in_progress'">
            <IonItem>
              <IonInput label="Heimpunkte" label-placement="stacked" type="number" min="0"
                :value="draft.homeScore" @ionInput="changeScore('homeScore', $event.detail.value)" />
            </IonItem>
            <IonItem>
              <IonInput label="Gastpunkte" label-placement="stacked" type="number" min="0"
                :value="draft.awayScore" @ionInput="changeScore('awayScore', $event.detail.value)" />
            </IonItem>
            <IonItem v-if="!isVolleyball">
              <IonToggle :checked="draft.wentOvertime"
                @ionChange="draft.wentOvertime = Boolean($event.detail.checked)">
                Overtime
              </IonToggle>
            </IonItem>
            <IonNote>Bei Periodenerfassung müssen die Summen dem Gesamtergebnis entsprechen.</IonNote>
            <IonItem v-for="period in draft.periods" :key="period.number">
              <IonSelect :value="period.kind" aria-label="Periodentyp"
                @ionChange="period.kind = $event.detail.value">
                <IonSelectOption value="regular">Regulär</IonSelectOption>
                <IonSelectOption value="overtime">Overtime</IonSelectOption>
                <IonSelectOption value="set">Satz</IonSelectOption>
              </IonSelect>
              <IonInput type="number" min="0" :label="'Heim ' + period.number"
                :value="period.homeScore"
                @ionInput="period.homeScore = Number($event.detail.value ?? 0)" />
              <IonInput type="number" min="0" :label="'Gast ' + period.number"
                :value="period.awayScore"
                @ionInput="period.awayScore = Number($event.detail.value ?? 0)" />
            </IonItem>
            <IonButton fill="outline" size="small" @click="addPeriod">Periode hinzufügen</IonButton>
            <IonButton v-if="draft.periods.length" fill="clear" size="small" @click="removePeriod">
              Letzte Periode entfernen
            </IonButton>
          </template>
          <IonItem>
            <IonTextarea label="Notizen" label-placement="stacked" :auto-grow="true"
              :value="draft.notes ?? ''" @ionInput="draft.notes = String($event.detail.value ?? '') || null" />
          </IonItem>
          <IonItem>
            <IonToggle :checked="draft.published"
              @ionChange="draft.published = Boolean($event.detail.checked)">
              Öffentlich anzeigen
            </IonToggle>
          </IonItem>
        </IonList>
        <IonButton expand="block" :disabled="saving || !draft.competitionSeasonId ||
          !draft.homeTeamId || !draft.awayTeamId || draft.homeTeamId === draft.awayTeamId ||
          !localDate" @click="saveGame">
          {{ saving ? 'Speichern …' : 'Spiel speichern' }}
        </IonButton>
        <IonButton v-if="editing && canCreate" color="danger" fill="outline"
          expand="block" :disabled="saving" @click="deleteGame">Spiel löschen</IonButton>
      </IonContent>
    </IonModal>
  </div>
</template>

<style scoped>
.games-toolbar { display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 12px; }
.games-toolbar ion-select { min-width: 180px; flex: 1; max-width: 340px; }
</style>
