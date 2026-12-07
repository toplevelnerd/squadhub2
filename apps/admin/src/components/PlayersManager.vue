<script setup lang="ts">
import {
  IonButton, IonCard, IonCardHeader, IonCardTitle, IonCardContent,
  IonInput, IonItem, IonList, IonModal, IonContent, IonHeader,
  IonToolbar, IonTitle, IonButtons, IonToggle, IonSelect, IonSelectOption,
  IonSpinner, IonNote, IonChip, IonTextarea,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import type { TeamRecord } from '../services/catalogApi.js';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { playersApi, type Player, type PlayerDraft, type RosterEntry,
  type RosterRequest, type TransferRequest } from '../services/playersApi.js';

const props = defineProps<{ clubId: string; sportCode: string; teams: TeamRecord[] }>();
const players = ref<Player[]>([]);
const seasons = ref<Season[]>([]);
const selectedSeason = ref('');
const selectedTeam = ref('');
const roster = ref<RosterEntry[]>([]);
const requests = ref<RosterRequest[]>([]);
const transfers = ref<TransferRequest[]>([]);
const busy = ref(false);
const saving = ref(false);
const error = ref('');
const editorOpen = ref(false);
const edited = ref<string | null>(null);
const clubRole = computed(() => authProfile.value?.clubRoles.find((x) => x.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const draft = reactive<PlayerDraft>({
  firstName: '', lastName: '', birthDate: null, nationality: null,
  portraitUrl: null, email: null, phone: null, biography: null, published: false,
});
const addPlayerId = ref('');
const jersey = ref<number | null>(null);
const position = ref('');
const transferPlayerId = ref('');
const transferClubId = ref('');
const transferDate = ref('');

const teamName = (id: string) => props.teams.find((team) => team.id === id)?.name ?? id;
function label(player: Player) { return player.firstName + ' ' + player.lastName; }
function formatError(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Aktion fehlgeschlagen.';
}
function clearDraft() {
  Object.assign(draft, {
    firstName: '', lastName: '', birthDate: null, nationality: null,
    portraitUrl: null, email: null, phone: null, biography: null, published: false,
  } satisfies PlayerDraft);
}
function openCreate() {
  if (!canManage.value) return;
  edited.value = null;
  clearDraft();
  editorOpen.value = true;
}
function openEdit(player: Player) {
  if (!canManage.value) return;
  edited.value = player.id;
  Object.assign(draft, {
    firstName: player.firstName, lastName: player.lastName, birthDate: player.birthDate,
    nationality: player.nationality, portraitUrl: player.portraitUrl,
    email: player.email, phone: player.phone, biography: player.biography,
    published: player.published,
  } satisfies PlayerDraft);
  editorOpen.value = true;
}
async function load() {
  busy.value = true;
  error.value = '';
  try {
    const [p, s, r, t] = await Promise.all([
      playersApi.list(props.clubId), gamesApi.listSeasons(props.sportCode),
      playersApi.rosterRequests(props.clubId), playersApi.transferRequests(props.clubId),
    ]);
    players.value = p.items;
    seasons.value = s.items;
    requests.value = r.items;
    transfers.value = t.items;
    if (!selectedSeason.value || !s.items.some((x) => x.id === selectedSeason.value)) {
      selectedSeason.value = s.items[0]?.id ?? '';
    }
    if (!props.teams.some((t) => t.id === selectedTeam.value)) {
      selectedTeam.value = props.teams[0]?.id ?? '';
    }
    await loadRoster();
  } catch (cause) { error.value = formatError(cause); }
  finally { busy.value = false; }
}
async function loadRoster() {
  roster.value = [];
  if (!selectedSeason.value || !selectedTeam.value) return;
  try {
    const result = await playersApi.roster(selectedTeam.value, selectedSeason.value);
    roster.value = result.items;
  } catch (cause) { error.value = formatError(cause); }
}
watch(() => [props.clubId, props.sportCode], () => void load());
watch(() => props.teams.length, () => {
  if (!props.teams.find((x) => x.id === selectedTeam.value)) {
    selectedTeam.value = props.teams[0]?.id ?? '';
  }
  void loadRoster();
});
watch(() => [selectedTeam.value, selectedSeason.value], () => void loadRoster());
onMounted(() => void load());

async function save() {
  if (!draft.firstName.trim() || !draft.lastName.trim() || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    if (edited.value) await playersApi.update(edited.value, { ...draft });
    else await playersApi.create(props.clubId, { ...draft });
    editorOpen.value = false;
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
async function addToTeam(crossClub = false) {
  if (!selectedSeason.value || !selectedTeam.value || !addPlayerId.value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const input = {
      playerId: addPlayerId.value, teamId: selectedTeam.value,
      seasonId: selectedSeason.value, jerseyNumber: jersey.value,
      position: position.value.trim() || null,
    };
    if (crossClub) await playersApi.requestCross(input);
    else await playersApi.assignOwn(input);
    addPlayerId.value = '';
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
async function setPrimary(playerId: string) {
  if (!selectedSeason.value || !selectedTeam.value || saving.value) return;
  saving.value = true;
  try {
    await playersApi.setPrimary(playerId, selectedSeason.value, selectedTeam.value);
    await loadRoster();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
async function reviewRoster(request: RosterRequest, approved: boolean) {
  saving.value = true;
  try {
    await playersApi.reviewRosterRequest(request.id, approved);
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
async function createTransfer() {
  if (!transferPlayerId.value || !transferClubId.value || !transferDate.value) return;
  saving.value = true;
  try {
    await playersApi.requestTransfer(transferPlayerId.value, transferClubId.value, transferDate.value);
    transferPlayerId.value = '';
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
async function reviewTransfer(request: TransferRequest, approved: boolean) {
  saving.value = true;
  try {
    await playersApi.reviewTransfer(request.id, props.clubId, approved);
    await load();
  } catch (cause) { error.value = formatError(cause); }
  finally { saving.value = false; }
}
</script>

<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div class="toolbar">
      <IonButton v-if="canManage" @click="openCreate">Spieler anlegen</IonButton>
      <IonButton fill="clear" @click="load">Aktualisieren</IonButton>
    </div>
    <IonSpinner v-if="busy" />
    <IonCard>
      <IonCardHeader><IonCardTitle>Spielerstamm</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonNote>Stammdaten gehören ausschließlich zum aktuellen Stammverein. Private Kontaktdaten werden nicht veröffentlicht.</IonNote>
        <IonList>
          <IonItem v-for="player in players" :key="player.id">
            <div>
              <strong>{{ label(player) }}</strong>
              <p>{{ player.published ? 'Öffentlich sichtbar' : 'Privat' }}
                <span v-if="player.birthDate"> · {{ player.birthDate }}</span></p>
            </div>
            <IonButton v-if="canManage" slot="end" fill="outline" size="small"
              @click="openEdit(player)">Bearbeiten</IonButton>
          </IonItem>
        </IonList>
        <p v-if="!players.length">Noch keine Spieler hinterlegt.</p>
      </IonCardContent>
    </IonCard>
    <IonCard>
      <IonCardHeader><IonCardTitle>Saison-Kader</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem>
          <IonSelect label="Saison" label-placement="stacked" :value="selectedSeason"
            @ionChange="selectedSeason = String($event.detail.value ?? '')">
            <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
              {{ season.label }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonSelect label="Team" label-placement="stacked" :value="selectedTeam"
            @ionChange="selectedTeam = String($event.detail.value ?? '')">
            <IonSelectOption v-for="team in teams" :key="team.id" :value="team.id">
              {{ team.name }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonList>
          <IonItem v-for="entry in roster" :key="entry.playerId">
            <div>
              <strong>{{ entry.firstName }} {{ entry.lastName }}</strong>
              <p>{{ entry.position ?? 'Ohne Position' }}
                <span v-if="entry.jerseyNumber !== null"> · #{{ entry.jerseyNumber }}</span>
              </p>
            </div>
            <IonChip v-if="entry.primary" slot="end">Primary</IonChip>
            <IonButton v-else-if="canManage" slot="end" size="small" fill="clear"
              @click="setPrimary(entry.playerId)">Primary</IonButton>
          </IonItem>
        </IonList>
        <p v-if="!roster.length">Keine Kaderzuordnungen.</p>
        <template v-if="canManage && selectedSeason && selectedTeam">
          <IonItem>
            <IonSelect label="Eigener Spieler" label-placement="stacked" :value="addPlayerId"
              @ionChange="addPlayerId = String($event.detail.value ?? '')">
              <IonSelectOption v-for="player in players" :key="player.id" :value="player.id">
                {{ label(player) }}
              </IonSelectOption>
            </IonSelect>
          </IonItem>
          <IonItem><IonInput label="Trikotnummer" label-placement="stacked" type="number"
            :value="jersey" @ionInput="jersey = $event.detail.value === '' ? null :
              Number($event.detail.value)" /></IonItem>
          <IonItem><IonInput label="Position" label-placement="stacked" :value="position"
            @ionInput="position = String($event.detail.value ?? '')" /></IonItem>
          <IonButton :disabled="saving || !addPlayerId" @click="addToTeam(false)">
            Eigenen Spieler zuordnen
          </IonButton>
          <IonNote>Fremde Spieler benötigen eine Freigabe durch ihren Stammverein. Dafür die Spieler-ID eintragen.</IonNote>
          <IonItem><IonInput label="Fremde Spieler-ID" label-placement="stacked"
            :value="addPlayerId" @ionInput="addPlayerId = String($event.detail.value ?? '')" /></IonItem>
          <IonButton :disabled="saving || !addPlayerId" fill="outline"
            @click="addToTeam(true)">Freigabe anfordern</IonButton>
        </template>
      </IonCardContent>
    </IonCard>
    <IonCard v-if="requests.length">
      <IonCardHeader><IonCardTitle>Offene Kaderfreigaben</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem v-for="request in requests" :key="request.id">
          <div>
            {{ request.firstName }} {{ request.lastName }}
            <p>{{ teamName(request.teamId) }} · {{ request.state }}</p>
          </div>
          <IonButton v-if="canManage && request.requestingClubId !== clubId"
            slot="end" size="small" :disabled="saving"
            @click="reviewRoster(request, true)">Genehmigen</IonButton>
          <IonButton v-if="canManage && request.requestingClubId !== clubId"
            slot="end" size="small" color="danger" fill="outline" :disabled="saving"
            @click="reviewRoster(request, false)">Ablehnen</IonButton>
        </IonItem>
      </IonCardContent>
    </IonCard>
    <IonCard v-if="canManage">
      <IonCardHeader><IonCardTitle>Stammclubwechsel</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonNote>Ein Wechsel wird erst nach Zustimmung beider Vereine wirksam. Als Zielverein kannst du einen Antrag stellen.</IonNote>
        <IonItem><IonInput label="Spieler-ID" label-placement="stacked"
          :value="transferPlayerId" @ionInput="transferPlayerId = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Zielverein-ID" label-placement="stacked"
          :value="transferClubId" @ionInput="transferClubId = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Wirksam ab" type="date" label-placement="stacked"
          :value="transferDate" @ionInput="transferDate = String($event.detail.value ?? '')" /></IonItem>
        <IonButton :disabled="saving || !transferPlayerId || !transferClubId || !transferDate"
          @click="createTransfer">Transfer beantragen</IonButton>
      </IonCardContent>
    </IonCard>
    <IonCard v-if="transfers.length">
      <IonCardHeader><IonCardTitle>Offene Stammclubwechsel</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem v-for="transfer in transfers" :key="transfer.id">
          <div>
            {{ transfer.playerId }}
            <p>{{ transfer.previousClubId }} → {{ transfer.nextClubId }}
              · {{ transfer.effectiveFrom }}</p>
          </div>
          <IonButton v-if="canManage" :disabled="saving" slot="end" size="small"
            @click="reviewTransfer(transfer, true)">Zustimmen</IonButton>
          <IonButton v-if="canManage" :disabled="saving" slot="end" size="small"
            color="danger" fill="outline" @click="reviewTransfer(transfer, false)">Ablehnen</IonButton>
        </IonItem>
      </IonCardContent>
    </IonCard>

    <IonModal :is-open="editorOpen" @didDismiss="editorOpen = false">
      <IonHeader><IonToolbar>
        <IonTitle>{{ edited ? 'Spieler bearbeiten' : 'Spieler anlegen' }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="editorOpen = false">Schließen</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <IonList>
          <IonItem><IonInput label="Vorname" label-placement="stacked" :value="draft.firstName"
            @ionInput="draft.firstName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Nachname" label-placement="stacked" :value="draft.lastName"
            @ionInput="draft.lastName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput label="Geburtsdatum (privat)" type="date" label-placement="stacked"
            :value="draft.birthDate" @ionInput="draft.birthDate = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput label="Nationalität (privat)" label-placement="stacked"
            :value="draft.nationality" @ionInput="draft.nationality = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput label="E-Mail (privat)" type="email" label-placement="stacked"
            :value="draft.email" @ionInput="draft.email = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput label="Telefon (privat)" label-placement="stacked"
            :value="draft.phone" @ionInput="draft.phone = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput label="Bild-URL" type="url" label-placement="stacked"
            :value="draft.portraitUrl" @ionInput="draft.portraitUrl = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonTextarea label="Öffentliche Beschreibung" label-placement="stacked"
            :value="draft.biography" @ionInput="draft.biography = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonToggle :checked="draft.published"
            @ionChange="draft.published = Boolean($event.detail.checked)">
            Öffentlich anzeigen
          </IonToggle></IonItem>
        </IonList>
        <IonButton expand="block" :disabled="saving || !draft.firstName || !draft.lastName"
          @click="save">{{ saving ? 'Speichern …' : 'Spieler speichern' }}</IonButton>
      </IonContent>
    </IonModal>
  </div>
</template>
<style scoped>
.toolbar { display:flex; gap:12px; justify-content:flex-end; }
</style>
