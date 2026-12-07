<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonItem, IonSearchbar, IonSelect,
  IonSelectOption, IonSpinner,
} from '@ionic/vue';
import { computed, onMounted, ref } from 'vue';
import { gamesApi, type Season } from '../services/gamesApi.js';
import { playersApi, type PlayerTeamHistoryRow } from '../services/playersApi.js';
import { isCurrentSeason } from '../services/seasonInterval.js';

const props = defineProps<{ clubId: string; sportCode: string }>();
const { t } = useI18n({ useScope: 'global' });
const seasons = ref<Season[]>([]);
const rows = ref<PlayerTeamHistoryRow[]>([]);
const selectedSeason = ref('');
const query = ref('');
const offset = ref(0);
const nextOffset = ref<number | null>(null);
const loading = ref(false);
const filterError = ref('');
const error = ref('');
const currentSeason = computed(() => seasons.value.find((season) => isCurrentSeason(season, new Date()))?.id ?? '');
let requestNumber = 0;

async function loadRows(pageOffset = 0) {
  const requestId = ++requestNumber;
  rows.value = [];
  loading.value = true;
  nextOffset.value = null;
  error.value = '';
  try {
    const result = await playersApi.teamHistory(props.clubId, {
      seasonId: selectedSeason.value, query: query.value, offset: pageOffset,
    });
    if (requestId !== requestNumber) return;
    rows.value = result.items;
    offset.value = result.page.offset;
    nextOffset.value = result.page.nextOffset;
  } catch (cause) {
    if (requestId === requestNumber) error.value =
      cause instanceof Error ? cause.message : t('ui.playerTeamHistoryFailed');
  } finally {
    if (requestId === requestNumber) loading.value = false;
  }
}
function filterSeason(seasonId: string) {
  if (selectedSeason.value === seasonId) return;
  selectedSeason.value = seasonId;
  offset.value = 0;
  void loadRows();
}
function search(value: string) {
  const input = value.trim().slice(0, 120);
  if (query.value === input) return;
  query.value = input;
  offset.value = 0;
  void loadRows();
}
async function loadSeasonOptions() {
  try { seasons.value = (await gamesApi.listSeasons(props.sportCode)).items; }
  catch (cause) { filterError.value = cause instanceof Error ? cause.message : t('ui.seasonsLoadFailed'); }
}
onMounted(() => {
  void loadSeasonOptions();
  void loadRows();
});
</script>

<template>
  <IonCard :aria-busy="loading">
    <IonCardContent>
      <div class="history-filters">
        <IonSearchbar :placeholder="t('ui.historySearch')"
          :aria-label="t('ui.historySearch')" :debounce="250"
          @ionInput="search(String($event.detail.value ?? ''))" />
        <IonItem lines="none" class="history-season-filter">
          <IonSelect :label="t('ui.season')" label-placement="stacked" :value="selectedSeason"
            @ionChange="filterSeason(String($event.detail.value ?? ''))">
            <IonSelectOption value="">{{ t('ui.allSeasons') }}</IonSelectOption>
            <IonSelectOption v-for="season in seasons" :key="season.id" :value="season.id">
              {{ season.label }}{{ season.id === currentSeason ? ' · ' + t('ui.currentSeason') : '' }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
      </div>
      <p v-if="filterError" class="notice danger" role="alert">{{ filterError }}</p>
      <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
      <IonSpinner v-if="loading" name="crescent" />
      <div v-else-if="rows.length" class="history-table-wrap">
        <table class="history-table">
          <thead><tr>
            <th scope="col">{{ t('ui.playerDirectory') }}</th>
            <th scope="col">{{ t('ui.team') }}</th>
            <th scope="col">{{ t('ui.season') }}</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.playerId + ':' + row.teamId + ':' + row.seasonId">
              <td>{{ row.firstName }} {{ row.lastName }}</td>
              <td>{{ row.teamName }}</td>
              <td>{{ row.seasonLabel }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else-if="!error" class="empty">{{ t('ui.noPlayerTeamHistory') }}</p>
      <div v-if="offset > 0 || nextOffset !== null" class="history-paging">
        <IonButton fill="outline" :disabled="loading || offset === 0" @click="loadRows(Math.max(0, offset - 50))">
          {{ t('ui.previousPage') }}
        </IonButton>
        <IonButton fill="outline" :disabled="loading || nextOffset === null" @click="loadRows(nextOffset ?? 0)">
          {{ t('ui.nextPage') }}
        </IonButton>
      </div>
    </IonCardContent>
  </IonCard>
</template>
