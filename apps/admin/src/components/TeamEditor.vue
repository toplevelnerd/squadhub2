<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
  IonItem, IonList, IonInput, IonSelect, IonSelectOption, IonNote, IonIcon,
} from '@ionic/vue';
import { checkmarkOutline } from 'ionicons/icons';
import { computed, reactive, ref, watch } from 'vue';
import type { AgeGroup, Club, TeamDraft, TeamEditorData, TeamEntryChange, TeamRecord } from '../services/catalogApi.js';
import { isCurrentSeason } from '../services/seasonInterval.js';
import BrandingFields from './BrandingFields.vue';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  isOpen: boolean;
  isNew: boolean;
  initial: TeamEditorData | null;
  club: Club | null;
  team: TeamRecord | null;
  ageGroups: AgeGroup[];
  saving: boolean;
  nameError: string;
  competitionError: string;
}>();
const emit = defineEmits<{
  dismiss: [];
  'clear-name-error': [];
  'clear-competition-error': [];
  save: [draft: TeamDraft, entries: TeamEntryChange[]];
}>();

const federationId = ref('');
const federationOptions = computed(() => [...new Map(props.ageGroups.filter((g) => g.federationId && (g.isActive || g.id === props.initial?.ageGroupId))
  .map((g) => [g.federationId!, { id: g.federationId!, name: g.federationName ?? g.federationId! }])).values()]);
const selectableGroups = computed(() => props.ageGroups.filter((g) =>
  (g.federationId && g.federationId === federationId.value && (g.isActive || g.id === props.initial?.ageGroupId)) || (!federationId.value && g.id === props.initial?.ageGroupId)));
function chooseFederation(id: string) {
  federationId.value = id;
  draft.ageGroupId = '';
  emit('clear-name-error');
}
const draft = reactive<TeamDraft>({
  ageGroupId: '',
  teamName: '',
  titlePrefix: '',
  titleSuffix: '',
  titleOverride: '',
  shortNameOverride: '',
  branding: {
    logoMode: 'inherit', logoUrl: '',
    primaryColorMode: 'inherit', primaryColor: '',
    secondaryColorMode: 'inherit', secondaryColor: '',
  },
});
const name = ref('');
const shortName = ref('');
const readingLogo = ref(false);
const selectedEntries = ref(new Set<string>());
const competitionEntries = computed(() => props.initial?.competitionEntries);
const currentSeason = computed(() => {
  const now = new Date();
  return competitionEntries.value?.seasons.find((season) => isCurrentSeason(season, now));
});
const seasonEntries = computed(() => competitionEntries.value?.options.filter(
  (entry) => entry.seasonId === currentSeason.value?.id,
) ?? []);
const visibleEntries = computed(() => seasonEntries.value.filter((entry) => entry.selected ||
  (competitionEntries.value?.canEdit && (!entry.federationId || entry.federationId === federationId.value))));

function toggleEntry(id: string) {
  if (selectedEntries.value.has(id)) selectedEntries.value.delete(id);
  else selectedEntries.value.add(id);
  emit('clear-competition-error');
}

function effectiveBranding(field: 'logo' | 'primaryColor' | 'secondaryColor') {
  const key = field === 'logo' ? 'logoUrl' : field;
  const mode = draft.branding[`${field}Mode`];
  if (mode === 'inherit') return props.club?.[key] ?? null;
  return mode === 'override' ? draft.branding[key] : null;
}

function setBranding(field: 'logo' | 'primaryColor' | 'secondaryColor', value?: string | null) {
  const key = field === 'logo' ? 'logoUrl' : field;
  draft.branding[`${field}Mode`] = value === undefined ? 'inherit' : value === null ? 'clear' : 'override';
  draft.branding[key] = value ?? '';
}

watch(() => [props.isOpen, props.initial] as const, () => {
  if (!props.isOpen) return;
  const source = props.initial;
  selectedEntries.value = new Set(seasonEntries.value.filter((entry) => entry.selected)
    .map((entry) => entry.competitionSeasonId));
  name.value = props.team?.name ?? props.club?.name ?? '';
  shortName.value = props.team?.shortName ?? '';
  readingLogo.value = false;
  federationId.value = props.ageGroups.find((g) => g.id === source?.ageGroupId)?.federationId ?? '';
  Object.assign(draft, {
    ageGroupId: source?.ageGroupId ?? '',
    teamName: source?.teamName ?? '',
    titlePrefix: source?.titlePrefix ?? '',
    titleSuffix: source?.titleSuffix ?? '',
    titleOverride: source?.titleOverride ?? '',
    shortNameOverride: source?.shortNameOverride ?? '',
  });
  Object.assign(draft.branding, {
    logoMode: source?.branding.logoMode ?? 'inherit',
    logoUrl: source?.branding.logoUrl ?? '',
    primaryColorMode: source?.branding.primaryColorMode ?? 'inherit',
    primaryColor: source?.branding.primaryColor ?? '',
    secondaryColorMode: source?.branding.secondaryColorMode ?? 'inherit',
    secondaryColor: source?.branding.secondaryColor ?? '',
  });
}, { immediate: true });

function save() {
  const teamName = name.value.trim();
  const renamed = teamName !== props.team?.name;
  const enteredShortName = shortName.value.trim();
  const entries = visibleEntries.value
    .map((entry) => ({ ...entry, next: selectedEntries.value.has(entry.competitionSeasonId) }))
    .filter((entry) => entry.next !== entry.selected)
    .map((entry) => ({ competitionSeasonId: entry.competitionSeasonId, selected: entry.next }));
  emit('save', {
    ...draft,
    ...(renamed ? { teamName, titleOverride: teamName, titlePrefix: '', titleSuffix: '' } : {}),
    shortNameOverride: renamed || enteredShortName !== props.team?.shortName
      ? enteredShortName || teamName
      : draft.shortNameOverride,
    branding: { ...draft.branding },
  }, entries);
}
</script>

<template>
  <IonModal class="team-editor" :is-open="isOpen" @didDismiss="emit('dismiss')">
    <IonHeader>
      <IonToolbar>
        <IonTitle>{{ isNew ? t('ui.teamAdd') : t('ui.teamEdit') }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="emit('dismiss')">{{ t('ui.cancel') }}</IonButton></IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <IonList>
        <IonItem>
          <IonInput :label="t('ui.teamName')" label-placement="stacked" :maxlength="200" :value="name"
            :disabled="saving" :aria-invalid="!!nameError"
            :aria-describedby="nameError ? 'team-name-error' : undefined"
            @ionInput="name = String($event.detail.value ?? ''); emit('clear-name-error')" />
        </IonItem>
        <p v-if="nameError" id="team-name-error" class="name-error" role="alert">{{ nameError }}</p>
        <IonItem>
          <IonSelect :label="t('ui.federation')" label-placement="stacked" :value="federationId"
            :disabled="saving || Boolean(initial && ageGroups.find((g) => g.id === initial?.ageGroupId)?.federationId)"
            @ionChange="chooseFederation(String($event.detail.value ?? ''))">
            <IonSelectOption v-for="f in federationOptions" :key="f.id" :value="f.id">{{ f.name }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonSelect :label="t('ui.ageGroup')" label-placement="stacked" :value="draft.ageGroupId" :disabled="saving"
            @ionChange="draft.ageGroupId = String($event.detail.value ?? ''); emit('clear-name-error')">
            <IonSelectOption v-for="age in selectableGroups" :key="age.id" :value="age.id">{{ age.label }} ({{ age.code }})</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonInput :label="t('ui.shortName')" label-placement="stacked" :maxlength="400" :value="shortName"
            @ionInput="shortName = String($event.detail.value ?? '')" />
        </IonItem>
        <BrandingFields v-if="isOpen" v-model:reading="readingLogo" :disabled="saving"
          :logo-url="effectiveBranding('logo')" :primary-color="effectiveBranding('primaryColor')"
          :secondary-color="effectiveBranding('secondaryColor')" :primary-label="t('ui.teamColor')"
          :secondary-label="t('ui.secondaryColor')" :inherit-logo="draft.branding.logoMode !== 'inherit'"
          :inherit-primary="draft.branding.primaryColorMode !== 'inherit'"
          :inherit-secondary="draft.branding.secondaryColorMode !== 'inherit'"
          @logo="setBranding('logo', $event)" @primary="setBranding('primaryColor', $event)"
          @secondary="setBranding('secondaryColor', $event)" @reset-logo="setBranding('logo')"
          @reset-primary="setBranding('primaryColor')" @reset-secondary="setBranding('secondaryColor')" />
      </IonList>
      <section v-if="competitionEntries" class="team-competitions" aria-labelledby="team-competitions-label">
        <h2 id="team-competitions-label">{{ t('ui.competitions') }}</h2>
        <p v-if="currentSeason" class="team-competition-season">{{ currentSeason.label }}</p>
        <p v-if="!currentSeason">{{ t('ui.teamCompetitionNoCurrentSeason') }}</p>
        <div v-else-if="visibleEntries.length" role="group" aria-labelledby="team-competitions-label" class="competition-chips">
          <button v-for="entry in visibleEntries" :key="entry.competitionSeasonId" type="button"
            class="competition-chip" :aria-pressed="selectedEntries.has(entry.competitionSeasonId)"
            :disabled="saving || !competitionEntries.canEdit" @click="toggleEntry(entry.competitionSeasonId)">
            <IonIcon v-if="selectedEntries.has(entry.competitionSeasonId)" :icon="checkmarkOutline" aria-hidden="true" />
            {{ entry.name }}
          </button>
        </div>
        <p v-else>{{ t('ui.teamCompetitionNoOptions') }}</p>
        <p v-if="competitionError" class="name-error" role="alert">{{ competitionError }}</p>
      </section>
      <IonNote v-if="!ageGroups.length">{{ t('ui.noAgeGroups') }}</IonNote>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || readingLogo || !name.trim() || !draft.ageGroupId" @click="save">
        {{ saving ? t('ui.saving') : t('ui.save') }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
ion-modal.team-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
.name-error { color: var(--ion-color-danger); margin: .4rem 1rem .7rem; }
.team-competitions { padding: 0 1rem; }
.team-competitions h2 { font-size: 1rem; margin-bottom: .25rem; }
.team-competitions p { margin-block: .4rem; }
.team-competition-season { color: var(--ion-color-medium-shade); }
.competition-chips { display: flex; flex-wrap: wrap; gap: .5rem; }
.competition-chip {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  min-height: 44px;
  padding: .4rem .85rem;
  border: 1px solid var(--ion-color-medium);
  border-radius: 999px;
  background: transparent;
  color: var(--ion-text-color);
  font: inherit;
  text-align: start;
}
.competition-chip[aria-pressed="true"] {
  border-color: var(--ion-color-primary);
  background: rgba(var(--ion-color-primary-rgb), .14);
}
.competition-chip:focus-visible { outline: 2px solid var(--ion-color-primary); outline-offset: 2px; }
</style>
