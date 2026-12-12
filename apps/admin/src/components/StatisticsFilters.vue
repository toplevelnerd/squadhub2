<script setup lang="ts">
import { IonButton, IonIcon, IonItem, IonList, IonSelect, IonSelectOption } from '@ionic/vue';
import { filterOutline } from 'ionicons/icons';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { gamesApi, type StatisticsEdition } from '../services/gamesApi.js';
import { competitionPhaseKinds, type CompetitionPhase, type StatisticsScope } from '../services/statisticsScope.js';

const props = defineProps<{ seasonId: string; sportCode: string; clubId?: string; seasonLabel?: string; teamEditions?: StatisticsEdition[] }>();
const scope = defineModel<StatisticsScope>({ required: true });
const { t } = useI18n({ useScope: 'global' });
const open = ref(false);
const catalogEditions = ref<StatisticsEdition[]>([]);
const catalogPhases = ref<CompetitionPhase[]>([]);
const editionError = ref(false);
const phaseError = ref(false);
const editions = computed(() => props.teamEditions ?? catalogEditions.value);
const matchScope = computed(() => scope.value.matchScope ?? 'official');
const editionOptions = computed(() => editions.value.filter((edition) =>
  (edition.kind === 'friendly') === (matchScope.value === 'friendly')));
const selectedEdition = computed(() => editionOptions.value.find((edition) => edition.id === scope.value.competitionSeasonId));
const phases = computed(() => props.teamEditions ? selectedEdition.value?.phases ?? [] : catalogPhases.value);
const phaseKinds = computed(() => props.teamEditions
  ? competitionPhaseKinds.filter((kind) => editionOptions.value.some((edition) =>
    edition.phases.some((phase) => phase.kind === kind)))
  : competitionPhaseKinds);
const matchSelection = computed(() => scope.value.matchScope === 'friendly' ? 'friendly' :
  scope.value.phaseId ? 'phase:' + scope.value.phaseId :
  scope.value.phaseKind ? 'kind:' + scope.value.phaseKind : 'official');
const matchOptions = computed(() => [
  ...(!props.teamEditions?.length || editions.value.some((edition) => edition.kind !== 'friendly')
    ? [{ value: 'official', label: t(props.teamEditions ? 'ui.statisticsOfficialShort' : 'ui.statisticsOfficial') }] : []),
  ...(!props.teamEditions || editions.value.some((edition) => edition.kind === 'friendly')
    ? [{ value: 'friendly', label: t('ui.statisticsFriendly') }] : []),
  ...(matchScope.value === 'friendly' ? [] : scope.value.competitionSeasonId
    ? phases.value.map((phase) => ({ value: 'phase:' + phase.id, label: phase.name }))
    : phaseKinds.value.map((kind) => ({ value: 'kind:' + kind, label: t('ui.competitionPhase_' + kind) }))),
]);
const summary = computed(() => [
  props.seasonLabel,
  selectedEdition.value?.name ?? (editionOptions.value.length ? t('ui.allCompetitions') : undefined),
  matchOptions.value.find((option) => option.value === matchSelection.value)?.label,
].filter(Boolean).join(' · '));

watch(() => [props.seasonId, props.sportCode, props.teamEditions !== undefined, props.clubId] as const,
  async ([seasonId, sportCode, teamScoped], _old, onCleanup) => {
    let current = true;
    onCleanup(() => { current = false; });
    catalogEditions.value = [];
    editionError.value = false;
    if (!seasonId || teamScoped) return;
    try {
      const { items } = await gamesApi.listCompetitions(seasonId, props.clubId);
      if (current) catalogEditions.value = items.flatMap((item) =>
        item.competitionSeasonId && item.sportCode === sportCode
          ? [{ id: item.competitionSeasonId, name: item.editionName ?? item.name, kind: item.kind, phases: [] }]
          : []);
    } catch {
      if (current) editionError.value = true;
    }
  }, { immediate: true });

watch(() => [scope.value.competitionSeasonId, props.teamEditions !== undefined, props.clubId] as const,
  async ([id, teamScoped], _old, onCleanup) => {
    let current = true;
    onCleanup(() => { current = false; });
    catalogPhases.value = [];
    phaseError.value = false;
    if (!id || teamScoped) return;
    try {
      const { items } = await gamesApi.listCompetitionPhases(id, 'edition', props.clubId);
      if (current) catalogPhases.value = items;
    } catch {
      if (current) phaseError.value = true;
    }
  }, { immediate: true });

function chooseMatch(value: string) {
  const nextMatchScope = value === 'friendly' ? 'friendly' : 'official';
  const phaseId = phases.value.find((phase) => value === 'phase:' + phase.id)?.id;
  const phaseKind = phaseKinds.value.find((kind) => value === 'kind:' + kind);
  const competitionSeasonId = matchScope.value === nextMatchScope ? scope.value.competitionSeasonId : undefined;
  scope.value = {
    matchScope: nextMatchScope,
    ...(competitionSeasonId ? { competitionSeasonId } : {}),
    ...(phaseId ? { phaseId } : {}),
    ...(phaseKind ? { phaseKind } : {}),
  };
}
function chooseEdition(id: string) {
  scope.value = {
    matchScope: matchScope.value,
    ...(id ? { competitionSeasonId: id } : {}),
  };
}
</script>

<template>
  <div v-if="teamEditions" class="filter-summary">
    <p aria-live="polite">{{ summary }}</p>
    <IonButton fill="clear" type="button" :aria-label="t('ui.statisticsFilters')" :aria-expanded="open"
      @click="open = !open">
      <IonIcon slot="icon-only" :icon="filterOutline" aria-hidden="true" />
    </IonButton>
  </div>
  <IonList v-show="!teamEditions || open" class="statistics-filters">
    <slot name="season" />
    <IonItem>
      <IonSelect :label="t('ui.statisticsScope')" label-placement="stacked" :value="matchSelection"
        @ionChange="chooseMatch(String($event.detail.value))">
        <IonSelectOption v-for="option in matchOptions" :key="option.value" :value="option.value">
          {{ option.label }}
        </IonSelectOption>
      </IonSelect>
    </IonItem>
    <IonItem v-if="editionOptions.length">
      <IonSelect :label="t('ui.competitions')" label-placement="stacked" :value="scope.competitionSeasonId ?? ''"
        @ionChange="chooseEdition(String($event.detail.value ?? ''))">
        <IonSelectOption value="">{{ t('ui.allCompetitions') }}</IonSelectOption>
        <IonSelectOption v-for="edition in editionOptions" :key="edition.id" :value="edition.id">
          {{ edition.name }}
        </IonSelectOption>
      </IonSelect>
    </IonItem>
  </IonList>
  <p v-if="editionError || phaseError" class="notice danger" role="alert">{{ t('ui.statisticsFiltersFailed') }}</p>
</template>

<style scoped>
.statistics-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 8px; }
.filter-summary { display: flex; align-items: center; justify-content: space-between; gap: .75rem; margin-block-end: .4rem; }
.filter-summary p { margin: 0; font-size: .82rem; line-height: 1.4; color: var(--sh-muted); }
.filter-summary ion-button { flex: none; margin-inline-end: 0; }
</style>
