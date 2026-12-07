<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonIcon, IonInput,
  IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonSpinner,
} from '@ionic/vue';
import { addOutline, calendarOutline, checkmarkCircleOutline } from 'ionicons/icons';
import { computed, onMounted, reactive, ref } from 'vue';
import { authProfile } from '../services/auth.js';
import { gamesApi, type Season } from '../services/gamesApi.js';

const props = defineProps<{ sportCode: string; sportTypeId: string }>();
const { t } = useI18n({ useScope: 'global' });
const seasons = ref<Season[]>([]);
const selection = ref('');
const seasonFormOpen = ref(false);
const saving = ref(false);
const loading = ref(false);
const error = ref('');
const canManageGlobal = computed(() => Boolean(authProfile.value?.systemAdmin));
const activeSeason = computed(() => seasons.value.find((season) => season.id === selection.value));

const newSeason = reactive({ code: '', label: '', startsOn: '', endsOn: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
const newPhase = reactive({ code: 'regular' as 'pre' | 'regular' | 'post',
  startsOn: '', endsOn: '' });

function chooseSeason(id: string) {
  selection.value = id;
  newPhase.startsOn = '';
  newPhase.endsOn = '';
}
async function load() {
  loading.value = true;
  try {
    const result = await gamesApi.listSeasons(props.sportCode);
    seasons.value = result.items;
    if (!activeSeason.value) selection.value = seasons.value[0]?.id ?? '';
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.seasonsLoadFailed'); }
  finally { loading.value = false; }
}
async function execute(action: () => Promise<void>) {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    await action();
    await load();
  } catch (cause) { error.value = cause instanceof Error ? cause.message : t('ui.changeSaveFailed'); }
  finally { saving.value = false; }
}
onMounted(() => void load());
function createSeason() {
  if (!canManageGlobal.value || !props.sportTypeId || !newSeason.code || !newSeason.label ||
    !newSeason.startsOn || !newSeason.endsOn) return;
  void execute(async () => {
    const saved = await gamesApi.createSeason(props.sportTypeId,
      newSeason.code, newSeason.label, newSeason.startsOn, newSeason.endsOn, newSeason.timezone);
    selection.value = saved.id;
    seasonFormOpen.value = false;
    newSeason.code = '';
    newSeason.label = '';
  });
}
function addPhase() {
  if (!canManageGlobal.value || !activeSeason.value ||
    !newPhase.startsOn || !newPhase.endsOn) return;
  void execute(async () => {
    await gamesApi.addPhase(selection.value, newPhase.code, newPhase.startsOn, newPhase.endsOn);
    newPhase.startsOn = '';
    newPhase.endsOn = '';
  });
}

</script>

<template>
  <div class="competition-stack" :aria-busy="loading">
    <p v-if="error" class="notice danger" role="alert">{{ error }}</p>
    <IonSpinner v-if="loading" name="crescent" />
    <IonCard>
      <IonCardHeader class="section-card-title">
        <IonCardTitle>{{ t('ui.seasons') }}</IonCardTitle>
        <IonButton v-if="canManageGlobal" size="small" fill="outline"
          :disabled="loading || saving || !sportTypeId" :aria-expanded="seasonFormOpen"
          @click="seasonFormOpen = !seasonFormOpen">
          <IonIcon :icon="addOutline" slot="start" aria-hidden="true" /> {{ t('ui.seasonAdd') }}
        </IonButton>
      </IonCardHeader>
      <IonCardContent>
        <IonList v-if="seasons.length" class="records-list selection-list">
          <IonItem v-for="season in seasons" :key="season.id" button :detail="false"
            :disabled="saving" :aria-current="selection === season.id ? 'true' : undefined"
            @click="chooseSeason(season.id)">
            <IonIcon :icon="calendarOutline" slot="start" aria-hidden="true" />
            <IonLabel><h3>{{ season.label }}</h3><p>{{ season.startsOn }} – {{ season.endsOn }}</p></IonLabel>
            <IonIcon v-if="selection === season.id" :icon="checkmarkCircleOutline" slot="end" aria-hidden="true" />
          </IonItem>
        </IonList>
        <p v-else-if="!loading" class="empty">{{ t('ui.noSeasons') }}</p>

        <div v-if="canManageGlobal && seasonFormOpen" class="section-form">
          <IonList>
            <IonItem><IonInput :label="t('ui.seasonCode')" label-placement="stacked" :value="newSeason.code"
              placeholder="2026-27" @ionInput="newSeason.code = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.name')" label-placement="stacked" :value="newSeason.label"
              placeholder="2026/27" @ionInput="newSeason.label = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.startInclusive')" label-placement="stacked" type="date"
              :value="newSeason.startsOn" @ionInput="newSeason.startsOn = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.endExclusive')" label-placement="stacked" type="date"
              :value="newSeason.endsOn" @ionInput="newSeason.endsOn = String($event.detail.value ?? '')" /></IonItem>
            <IonItem><IonInput :label="t('ui.timezone')" label-placement="stacked" :value="newSeason.timezone"
              @ionInput="newSeason.timezone = String($event.detail.value ?? '')" /></IonItem>
          </IonList>
          <IonButton :disabled="loading || saving || !sportTypeId || !newSeason.code || !newSeason.label ||
            !newSeason.startsOn || !newSeason.endsOn" @click="createSeason">{{ t('ui.seasonSave') }}</IonButton>
        </div>

        <details v-if="canManageGlobal && activeSeason" :key="activeSeason.id" class="section-details">
          <summary>{{ t('ui.seasonPhase') }} · {{ activeSeason.label }}</summary>
          <div class="season-phase-form">
            <IonNote>{{ t('ui.phaseOverlap') }}</IonNote>
            <IonList>
              <IonItem><IonSelect :label="t('ui.phase')" label-placement="stacked" :value="newPhase.code"
                @ionChange="newPhase.code = $event.detail.value">
                <IonSelectOption value="pre">{{ t('ui.preseason') }}</IonSelectOption>
                <IonSelectOption value="regular">{{ t('ui.regularSeason') }}</IonSelectOption>
                <IonSelectOption value="post">{{ t('ui.postseason') }}</IonSelectOption>
              </IonSelect></IonItem>
              <IonItem><IonInput :label="t('ui.start')" type="date" :value="newPhase.startsOn"
                @ionInput="newPhase.startsOn = String($event.detail.value ?? '')" /></IonItem>
              <IonItem><IonInput :label="t('ui.endExclusive')" type="date" :value="newPhase.endsOn"
                @ionInput="newPhase.endsOn = String($event.detail.value ?? '')" /></IonItem>
            </IonList>
            <IonButton :disabled="loading || saving || !newPhase.startsOn || !newPhase.endsOn"
              @click="addPhase">{{ t('ui.phaseSave') }}</IonButton>
          </div>
        </details>
      </IonCardContent>
    </IonCard>
  </div>
</template>
