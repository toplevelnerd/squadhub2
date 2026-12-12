<script setup lang="ts">
import { IonButton, IonCheckbox, IonInput, IonItem, IonList, IonSelect, IonSelectOption } from '@ionic/vue';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type Competition } from '../services/gamesApi.js';

const props = defineProps<{ federationId: string; sportTypeId: string; clubId: string; canManage: boolean; systemAdmin: boolean }>();
const { t } = useI18n({ useScope: 'global' });
const items = ref<Competition[]>([]);
const name = ref('');
const kind = ref<Competition['kind']>('league');
const shared = ref(false);
const busy = ref(false);
const error = ref('');
const revision = ref(0);
async function load() {
  const { items: rows } = await gamesApi.listCompetitions(undefined, props.clubId, props.federationId);
  items.value = [...new Map(rows.map((row) => [row.id, row])).values()];
}
async function change(action: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { await action(); await load(); }
  catch (cause) { revision.value++; error.value = cause instanceof Error ? cause.message : t('ui.actionFailed'); }
  finally { busy.value = false; }
}
function create() {
  if (!name.value.trim()) return;
  void change(async () => {
    await gamesApi.createCompetition(props.sportTypeId, name.value.trim(), kind.value, props.federationId,
      props.systemAdmin && shared.value ? undefined : props.clubId);
    name.value = '';
    shared.value = false;
  });
}
watch(() => [props.clubId, props.federationId], () => void change(async () => {}), { immediate: true });
</script>
<template>
  <p v-if="error" role="alert" class="notice danger">{{ error }}</p>
  <IonList class="records-list">
    <IonItem v-for="item in items" :key="item.id + revision">
      <IonCheckbox :checked="item.selected" :disabled="busy || !canManage" justify="space-between"
        @ionChange="change(() => gamesApi.selectCompetition(item.id, clubId, $event.detail.checked))">
        {{ item.name }} <small>{{ t(item.ownerClubId ? 'ui.privateCompetition' : 'ui.federationPreset') }}</small>
      </IonCheckbox>
    </IonItem>
  </IonList>
  <form v-if="canManage" @submit.prevent="create">
    <IonItem><IonInput v-model="name" :label="t('ui.competitionName')" :maxlength="200" /></IonItem>
    <IonItem><IonSelect v-model="kind" :label="t('ui.type')">
      <IonSelectOption v-for="value in ['league','cup','tournament','friendly']" :key="value" :value="value">{{ t('ui.' + value) }}</IonSelectOption>
    </IonSelect></IonItem>
    <IonItem v-if="systemAdmin"><IonCheckbox v-model="shared">{{ t('ui.publishPreset') }}</IonCheckbox></IonItem>
    <IonButton type="submit" :disabled="busy || !name.trim()">{{ t('ui.competitionCreate') }}</IonButton>
  </form>
</template>
