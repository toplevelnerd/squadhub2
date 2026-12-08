<script setup lang="ts">
import { IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote } from '@ionic/vue';
import { arrowBackOutline } from 'ionicons/icons';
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
function selectClub(id: string) {
  if (busy.value) return;
  selected.value = id;
  form.value = null;
  error.value = '';
}
function open(owner: string | null, entry: OpponentTeam | null = null) {
  if (!props.canManage || busy.value || (owner && owner !== club.value?.id)) return;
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
    if (draft.owner) {
      if (draft.entry) await opponentsApi.updateTeam(context, draft.owner, draft.entry.id, name.value, active ?? draft.entry.active);
      else await opponentsApi.createTeam(context, draft.owner, name.value);
    } else if (draft.entry) {
      await opponentsApi.updateClub(context, draft.entry.id, name.value, active ?? draft.entry.active);
    } else {
      await opponentsApi.createClub(context, name.value);
    }
    if (props.clubId === context) {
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
    <IonCardHeader><IonCardTitle>{{ club?.name ?? t('ui.opponents') }}</IonCardTitle></IonCardHeader>
    <IonCardContent>
      <template v-if="!club">
        <p>{{ t('ui.opponentsHint') }}</p>
        <p v-if="!items.length">{{ t('ui.noOpponents') }}</p>
        <IonList v-else>
          <IonItem v-for="item in items" :key="item.id" button :detail="true" :disabled="busy"
            @click="selectClub(item.id)">
            <IonLabel>{{ item.name }}</IonLabel>
            <IonNote v-if="!item.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
          </IonItem>
        </IonList>
        <IonButton v-if="canManage" size="small" :disabled="busy" @click="open(null)">{{ t('ui.opponentAdd') }}</IonButton>
      </template>
      <section v-else>
        <IonButton fill="clear" size="small" :disabled="busy" @click="selectClub('')">
          <IonIcon :icon="arrowBackOutline" slot="start" aria-hidden="true" /> {{ t('ui.opponents') }}
        </IonButton>
        <h3>{{ t('ui.teams') }}</h3>
        <IonButton v-if="canManage" fill="outline" size="small" :disabled="busy" @click="open(null, club)">{{ t('ui.opponentEdit') }}</IonButton>
        <IonButton v-if="canManage && club.active" size="small" :disabled="busy" @click="open(club.id)">{{ t('ui.opponentTeamAdd') }}</IonButton>
        <IonList v-if="club.teams.length">
          <IonItem v-for="team in club.teams" :key="team.id">
            <IonLabel>{{ team.name }}</IonLabel>
            <IonNote v-if="!team.active" slot="end">{{ t('ui.opponentInactive') }}</IonNote>
            <IonButton v-if="canManage" slot="end" fill="clear" :disabled="busy" @click="open(club.id, team)">{{ t('ui.opponentEdit') }}</IonButton>
          </IonItem>
        </IonList>
        <p v-else class="empty">{{ t('ui.noTeams') }}</p>
      </section>
      <form v-if="form" @submit.prevent="apply()">
        <IonItem>
          <IonInput :label="t('ui.name')" label-placement="stacked" :value="name" :maxlength="200" :readonly="busy"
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
