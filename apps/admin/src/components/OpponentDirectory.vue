<script setup lang="ts">
import { ref, watch } from 'vue';
import { IonButton, IonSpinner } from '@ionic/vue';
import { useI18n } from 'vue-i18n';
import OpponentsManager from './OpponentsManager.vue';
import { opponentsApi, type OpponentClub } from '../services/opponentsApi.js';

const props = defineProps<{ clubId: string; canManage: boolean; opponentId: string }>();
const emit = defineEmits<{ 'select-opponent': [id: string] }>();
const { t } = useI18n({ useScope: 'global' });
const items = ref<OpponentClub[]>([]);
const loading = ref(false);
const error = ref('');
let requestId = 0;
async function load() {
  const current = ++requestId;
  loading.value = true;
  error.value = '';
  try {
    const result = await opponentsApi.list(props.clubId);
    if (current === requestId) items.value = result.items;
  } catch (cause) {
    if (current === requestId) error.value = cause instanceof Error ? cause.message : t('ui.opponentsLoadFailed');
  } finally {
    if (current === requestId) loading.value = false;
  }
}
watch(() => props.clubId, () => { items.value = []; void load(); }, { immediate: true });
</script>

<template>
  <section :aria-busy="loading">
    <IonButton fill="clear" :disabled="loading" @click="load">{{ t('ui.refresh') }}</IonButton>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" name="crescent" />
    <OpponentsManager v-else :club-id="clubId" :items="items" :can-manage="canManage"
      :opponent-id="opponentId" @select-opponent="emit('select-opponent', $event)" @changed="load" />
  </section>
</template>
