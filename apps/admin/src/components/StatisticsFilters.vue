<script setup lang="ts">
import { IonItem, IonList, IonSelect, IonSelectOption } from '@ionic/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type Competition } from '../services/gamesApi.js';
import { competitionPhaseKinds, type CompetitionPhase, type StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{ seasonId: string; sportCode: string }>();
const scope = defineModel<StatisticsScope>({ required: true });
const { t } = useI18n({ useScope: 'global' });
const editions = ref<Competition[]>([]);
const phases = ref<CompetitionPhase[]>([]);
const editionError = ref(false);
const phaseError = ref(false);
const matchSelection = computed(() => scope.value.matchScope === 'friendly' ? 'friendly' :
  scope.value.phaseId ? 'phase:' + scope.value.phaseId :
  scope.value.phaseKind ? 'kind:' + scope.value.phaseKind : 'official');
const editionOptions = computed(() => editions.value.filter((edition) =>
  (edition.kind === 'friendly') === (scope.value.matchScope === 'friendly')));

watch(() => [props.seasonId, props.sportCode] as const, async ([seasonId, sportCode], _old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  editions.value = [];
  editionError.value = false;
  if (!seasonId) return;
  try {
    const { items } = await gamesApi.listCompetitions(seasonId);
    if (current) editions.value = items.filter((item) =>
      item.competitionSeasonId && item.sportCode === sportCode);
  } catch {
    if (current) editionError.value = true;
  }
}, { immediate: true });

watch(() => scope.value.competitionSeasonId, async (id, _old, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  phases.value = [];
  phaseError.value = false;
  if (!id) return;
  try {
    const { items } = await gamesApi.listCompetitionPhases(id);
    if (current) phases.value = items;
  } catch {
    if (current) phaseError.value = true;
  }
}, { immediate: true });

function chooseMatch(value: string) {
  const matchScope = value === 'friendly' ? 'friendly' : 'official';
  const phaseId = phases.value.find((phase) => value === 'phase:' + phase.id)?.id;
  const phaseKind = competitionPhaseKinds.find((kind) => value === 'kind:' + kind);
  const competitionSeasonId = (scope.value.matchScope ?? 'official') === matchScope
    ? scope.value.competitionSeasonId : undefined;
  scope.value = {
    matchScope,
    ...(competitionSeasonId ? { competitionSeasonId } : {}),
    ...(phaseId ? { phaseId } : {}),
    ...(phaseKind ? { phaseKind } : {}),
  };
}
function chooseEdition(id: string) {
  scope.value = {
    matchScope: scope.value.matchScope ?? 'official',
    ...(id ? { competitionSeasonId: id } : {}),
  };
}
</script>

<template>
  <IonList class="statistics-filters">
    <IonItem>
      <IonSelect :label="t('ui.statisticsScope')" label-placement="stacked" :value="matchSelection"
        @ionChange="chooseMatch(String($event.detail.value))">
        <IonSelectOption value="official">{{ t('ui.statisticsOfficial') }}</IonSelectOption>
        <IonSelectOption value="friendly">{{ t('ui.statisticsFriendly') }}</IonSelectOption>
        <template v-if="scope.matchScope !== 'friendly'">
          <IonSelectOption v-for="phase in phases" :key="phase.id" :value="'phase:' + phase.id">
            {{ phase.name }}
          </IonSelectOption>
          <template v-if="!scope.competitionSeasonId">
            <IonSelectOption v-for="kind in competitionPhaseKinds" :key="kind" :value="'kind:' + kind">
              {{ t('ui.competitionPhase_' + kind) }}
            </IonSelectOption>
          </template>
        </template>
      </IonSelect>
    </IonItem>
    <IonItem v-if="editionOptions.length">
      <IonSelect :label="t('ui.competitions')" label-placement="stacked" :value="scope.competitionSeasonId ?? ''"
        @ionChange="chooseEdition(String($event.detail.value ?? ''))">
        <IonSelectOption value="">{{ t('ui.allCompetitions') }}</IonSelectOption>
        <IonSelectOption v-for="edition in editionOptions" :key="edition.competitionSeasonId!" :value="edition.competitionSeasonId">
          {{ edition.editionName ?? edition.name }}
        </IonSelectOption>
      </IonSelect>
    </IonItem>
  </IonList>
  <p v-if="editionError || phaseError" class="notice danger" role="alert">{{ t('ui.statisticsFiltersFailed') }}</p>
</template>

<style scoped>
.statistics-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 8px; }
</style>
