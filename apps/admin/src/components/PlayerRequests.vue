<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonInput, IonItem, IonNote, IonSpinner } from '@ionic/vue';
import { computed, onMounted, ref } from 'vue';
import { authProfile } from '../services/auth.js';
import type { TeamRecord } from '../services/catalogApi.js';
import { playersApi, type RosterRequest, type TransferRequest } from '../services/playersApi.js';

const props = defineProps<{ clubId: string; teams: TeamRecord[] }>();
const { t } = useI18n({ useScope: 'global' });
const requests = ref<RosterRequest[]>([]);
const transfers = ref<TransferRequest[]>([]);
const saving = ref(false);
const busy = ref(false);
const error = ref('');
const transferPlayerId = ref('');
const transferClubId = ref('');
const transferDate = ref('');
const clubRole = computed(() => authProfile.value?.clubRoles.find((membership) => membership.clubId === props.clubId)?.role);
const canManage = computed(() => authProfile.value?.systemAdmin || clubRole.value === 'manager');
const teamName = (id: string) => props.teams.find((team) => team.id === id)?.name ?? id;
const formatError = (cause: unknown) => cause instanceof Error ? cause.message : t('ui.actionFailed');
async function load() {
  busy.value = true;
  try {
    const [roster, transfer] = await Promise.all([
      playersApi.rosterRequests(props.clubId), playersApi.transferRequests(props.clubId),
    ]);
    requests.value = roster.items;
    transfers.value = transfer.items;
  } catch (cause) { error.value = formatError(cause); }
  finally { busy.value = false; }
}
onMounted(() => void load());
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
  <div class="competition-stack" :aria-busy="busy">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="busy" name="crescent" />
    <p v-if="!busy && !requests.length && !transfers.length" class="empty">{{ t('ui.noPlayerRequests') }}</p>
    <IonCard v-if="requests.length">
      <IonCardHeader><IonCardTitle>{{ t('ui.pendingRosterApprovals') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem v-for="request in requests" :key="request.id">
          <div>
            {{ request.firstName }} {{ request.lastName }}
            <p>{{ teamName(request.teamId) }} · {{ request.state }}</p>
          </div>
          <IonButton v-if="canManage && request.requestingClubId !== clubId"
            slot="end" size="small" :disabled="saving"
            @click="reviewRoster(request, true)">{{ t('ui.approve') }}</IonButton>
          <IonButton v-if="canManage && request.requestingClubId !== clubId"
            slot="end" size="small" color="danger" fill="outline" :disabled="saving"
            @click="reviewRoster(request, false)">{{ t('ui.reject') }}</IonButton>
        </IonItem>
      </IonCardContent>
    </IonCard>
    <IonCard v-if="canManage">
      <IonCardHeader><IonCardTitle>{{ t('ui.homeClubTransfer') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonNote>{{ t('ui.transferInfo') }}</IonNote>
        <IonItem><IonInput :label="t('ui.playerId')" label-placement="stacked"
          :value="transferPlayerId" @ionInput="transferPlayerId = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.destinationClubId')" label-placement="stacked"
          :value="transferClubId" @ionInput="transferClubId = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.effectiveFrom')" type="date" label-placement="stacked"
          :value="transferDate" @ionInput="transferDate = String($event.detail.value ?? '')" /></IonItem>
        <IonButton :disabled="saving || !transferPlayerId || !transferClubId || !transferDate"
          @click="createTransfer">{{ t('ui.requestTransfer') }}</IonButton>
      </IonCardContent>
    </IonCard>
    <IonCard v-if="transfers.length">
      <IonCardHeader><IonCardTitle>{{ t('ui.pendingTransfers') }}</IonCardTitle></IonCardHeader>
      <IonCardContent>
        <IonItem v-for="transfer in transfers" :key="transfer.id">
          <div>
            {{ transfer.playerId }}
            <p>{{ transfer.previousClubId }} → {{ transfer.nextClubId }}
              · {{ transfer.effectiveFrom }}</p>
          </div>
          <IonButton v-if="canManage" :disabled="saving" slot="end" size="small"
            @click="reviewTransfer(transfer, true)">{{ t('ui.agree') }}</IonButton>
          <IonButton v-if="canManage" :disabled="saving" slot="end" size="small"
            color="danger" fill="outline" @click="reviewTransfer(transfer, false)">{{ t('ui.reject') }}</IonButton>
        </IonItem>
      </IonCardContent>
    </IonCard>
  </div>
</template>
