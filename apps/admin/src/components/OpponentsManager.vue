<script setup lang="ts">
import { IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonInput, IonItem, IonLabel, IonList, IonNote } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { opponentsApi, type OpponentClub, type OpponentTeam } from '../services/opponentsApi.js';
const { t } = useI18n({ useScope: 'global' });
const props = defineProps<{ clubId: string; items: OpponentClub[]; canManage: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const selected = ref('');
const club = computed(() => props.items.find((item) => item.id === selected.value));
const form = ref<{ owner: string | null; entry: OpponentTeam | null } | null>(null);
const name = ref('');
const busy = ref(false);
const error = ref('');
watch(() => props.clubId, () => { selected.value = ''; form.value = null; error.value = ''; });
function open(owner: string | null, entry: OpponentTeam | null = null) {
  form.value = { owner, entry };
  name.value = entry?.name ?? '';
  error.value = '';
}
async function apply(active?: boolean) {
  const draft = form.value;
  if (!props.canManage || !draft || busy.value || !name.value.trim()) return;
  busy.value = true;
  error.value = '';
  const context = props.clubId;
  try {
    const item = draft.owner
      ? draft.entry
        ? await opponentsApi.updateTeam(context, draft.owner, draft.entry.id, name.value, active ?? draft.entry.active)
        : await opponentsApi.createTeam(context, draft.owner, name.value)
      : draft.entry
        ? await opponentsApi.updateClub(context, draft.entry.id, name.value, active ?? draft.entry.active)
        : await opponentsApi.createClub(context, name.value);
    if (props.clubId === context) {
      if (!draft.owner) selected.value = item.id;
      form.value = null;
      emit('changed');
    }
  } catch (cause) {
    if (props.clubId === context) error.value = cause instanceof Error ? cause.message : t('ui.opponentsSaveFailed');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <IonCard>
    <IonCardHeader><IonCardTitle>{{ t('ui.opponents') }}</IonCardTitle></IonCardHeader>
    <IonCardContent>
      <p>{{ t('ui.opponentsHint') }}</p>
      <p v-if="!items.length">{{ t('ui.noOpponents') }}</p>
      <IonList v-else>
        <IonItem v-for="item in items" :key="item.id" button
          :color="selected === item.id ? 'light' : undefined"
          :aria-pressed="selected === item.id" @click="selected = item.id; form = null">
          <IonLabel>{{ item.name }}</IonLabel><IonNote v-if="!item.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
        </IonItem>
      </IonList>
      <IonButton v-if="canManage" size="small" @click="open(null)">{{ t('ui.opponentAdd') }}</IonButton>
      <section v-if="club">
        <h3>{{ club.name }} · {{ t('ui.teams') }}</h3>
        <IonButton v-if="canManage" fill="outline" size="small" @click="open(null, club)">{{ t('ui.opponentEdit') }}</IonButton>
        <IonButton v-if="canManage && club.active" size="small" @click="open(club.id)">{{ t('ui.opponentTeamAdd') }}</IonButton>
        <IonList v-if="club.teams.length">
          <IonItem v-for="team in club.teams" :key="team.id">
            <IonLabel>{{ team.name }}</IonLabel>
            <IonNote v-if="!team.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
            <IonButton v-if="canManage" slot="end" fill="clear" @click="open(club.id, team)">{{ t('ui.opponentEdit') }}</IonButton>
          </IonItem>
        </IonList>
      </section>
      <form v-if="form" @submit.prevent="apply()">
        <IonItem>
          <IonInput :label="t('ui.name')" label-placement="stacked" :value="name" :maxlength="200"
            @ionInput="name = String($event.detail.value ?? '')" />
        </IonItem>
        <IonButton type="submit" :disabled="busy || !name.trim()">{{ t('ui.opponentSave') }}</IonButton>
        <IonButton v-if="form.entry" type="button" fill="outline" :disabled="busy"
          @click="apply(!form.entry.active)">{{ t(form.entry.active ? 'ui.opponentArchive' : 'ui.opponentRestore') }}</IonButton>
        <IonButton type="button" fill="clear" :disabled="busy" @click="form = null">{{ t('ui.opponentCancel') }}</IonButton>
      </form>
      <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    </IonCardContent>
  </IonCard>
</template>
