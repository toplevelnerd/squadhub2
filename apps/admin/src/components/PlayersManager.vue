<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardHeader, IonCardTitle, IonCardContent,
  IonInput, IonItem, IonList, IonModal, IonContent, IonHeader,
  IonToolbar, IonTitle, IonButtons, IonToggle, IonLabel,
  IonSpinner, IonTextarea,
} from '@ionic/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { authProfile } from '../services/auth.js';
import { playersApi, type Player, type PlayerDraft } from '../services/playersApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{ clubId: string }>();
const players = ref<Player[]>([]);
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
function label(player: Player) { return player.firstName + ' ' + player.lastName; }
function formatError(cause: unknown) {
  return cause instanceof Error ? cause.message : t('ui.actionFailed');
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
    players.value = (await playersApi.list(props.clubId)).items;
  } catch (cause) { error.value = formatError(cause); }
  finally { busy.value = false; }
}
watch(() => props.clubId, () => void load());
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
</script>
<template>
  <div>
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <div v-if="canManage" class="records-toolbar team-toolbar player-list-actions">
      <IonButton @click="openCreate">{{ t('ui.playerCreate') }}</IonButton>
    </div>
    <IonSpinner v-if="busy" />
    <IonList v-else-if="players.length" class="records-list">
      <IonItem v-for="player in players" :key="player.id">
        <IonLabel>
          <h2>{{ label(player) }}</h2>
          <p>{{ player.published ? t('ui.publicVisible') : t('ui.private') }}</p>
        </IonLabel>
        <IonButton v-if="canManage" slot="end" fill="clear" size="small"
          :aria-label="t('ui.edit') + ': ' + label(player)"
          @click="openEdit(player)">{{ t('ui.edit') }}</IonButton>
      </IonItem>
    </IonList>
    <p v-else class="empty">{{ t('ui.noPlayers') }}</p>
    <IonModal :is-open="editorOpen" @didDismiss="editorOpen = false">
      <IonHeader><IonToolbar>
        <IonTitle>{{ edited ? t('ui.playerEdit') : t('ui.playerCreate') }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="editorOpen = false">{{ t('ui.close') }}</IonButton></IonButtons>
      </IonToolbar></IonHeader>
      <IonContent class="ion-padding">
        <IonList>
          <IonItem><IonInput :label="t('ui.firstName')" label-placement="stacked" :value="draft.firstName"
            @ionInput="draft.firstName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.lastName')" label-placement="stacked" :value="draft.lastName"
            @ionInput="draft.lastName = String($event.detail.value ?? '')" /></IonItem>
          <IonItem><IonInput :label="t('ui.birthDatePrivate')" type="date" label-placement="stacked"
            :value="draft.birthDate" @ionInput="draft.birthDate = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.nationalityPrivate')" label-placement="stacked"
            :value="draft.nationality" @ionInput="draft.nationality = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.emailPrivate')" type="email" label-placement="stacked"
            :value="draft.email" @ionInput="draft.email = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.phonePrivate')" label-placement="stacked"
            :value="draft.phone" @ionInput="draft.phone = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonInput :label="t('ui.imageUrl')" type="url" label-placement="stacked"
            :value="draft.portraitUrl" @ionInput="draft.portraitUrl = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonTextarea :label="t('ui.publicDescription')" label-placement="stacked"
            :value="draft.biography" @ionInput="draft.biography = String($event.detail.value ?? '') || null" /></IonItem>
          <IonItem><IonToggle :checked="draft.published"
            @ionChange="draft.published = Boolean($event.detail.checked)">
            {{ t('ui.publicShow') }}
          </IonToggle></IonItem>
        </IonList>
        <IonButton expand="block" :disabled="saving || !draft.firstName || !draft.lastName"
          @click="save">{{ saving ? t('ui.saving') : t('ui.playerSave') }}</IonButton>
      </IonContent>
    </IonModal>
  </div>
</template>
