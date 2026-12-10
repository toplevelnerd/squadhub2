<script setup lang="ts">
import { ref, watch } from 'vue';
import { IonSpinner } from '@ionic/vue';
import { useI18n } from 'vue-i18n';
import OpponentsManager from './OpponentsManager.vue';
import { catalogApi, type AgeGroup } from '../services/catalogApi.js';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';

const props = defineProps<{ clubId: string; canManage: boolean; opponentId: string; teamId: string | null; sportCode: string }>();
const emit = defineEmits<{ 'select-opponent': [id: string]; 'select-team': [id: string | null] }>();
const { t } = useI18n({ useScope: 'global' });
const items = ref<OpponentClub[]>([]);
const loading = ref(false);
const error = ref('');
const ageGroups = ref<AgeGroup[]>([]);
const ageGroupsError = ref('');
const loaded = ref(false);
let ageRequest = 0;
watch(() => props.sportCode, async (code) => {
  const current = ++ageRequest;
  ageGroups.value = [];
  ageGroupsError.value = '';
  if (!code) return;
  try {
    const sports = await catalogApi.listSports();
    const sport = sports.items.find((item) => item.code === code);
    if (!sport) return;
    const result = await catalogApi.listAgeGroups(sport.id, undefined, true);
    if (current === ageRequest) ageGroups.value = result.items;
  } catch (cause) {
    if (current === ageRequest) ageGroupsError.value = cause instanceof Error ? cause.message : t('ui.ageGroupRequired');
  }
}, { immediate: true });
let requestId = 0;
async function load() {
  const current = ++requestId;
  loading.value = true;
  error.value = '';
  try {
    const result = await opponentsApi.list(props.clubId);
    if (current === requestId) { items.value = result.items; loaded.value = true; }
  } catch (cause) {
    if (current === requestId) error.value = cause instanceof Error ? cause.message : t('ui.opponentsLoadFailed');
  } finally {
    if (current === requestId) loading.value = false;
  }
}
watch(() => props.clubId, () => { items.value = []; loaded.value = false; void load(); }, { immediate: true });
</script>

<template>
  <section :aria-busy="loading">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading && !loaded" name="crescent" />
    <OpponentsManager v-if="loaded || opponentId || !loading" v-show="loaded || !loading"
      :club-id="clubId" :items="items" :can-manage="canManage"
      :opponent-id="opponentId" :team-id="teamId" :age-groups="ageGroups" :age-groups-error="ageGroupsError"
      @select-team="emit('select-team', $event)" @select-opponent="emit('select-opponent', $event)" @changed="load" />
  </section>
</template>
