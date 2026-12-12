<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
  IonItem, IonList, IonInput, IonSelect, IonSelectOption, IonNote,
} from '@ionic/vue';
import { computed, reactive, ref, watch } from 'vue';
import type { AgeGroup, Club, TeamDraft, TeamRecord } from '../services/catalogApi.js';
import ImageCropField from './ImageCropField.vue';
import BrandingFields from './BrandingFields.vue';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  isOpen: boolean;
  isNew: boolean;
  initial: TeamDraft | null;
  club: Club | null;
  team: TeamRecord | null;
  ageGroups: AgeGroup[];
  saving: boolean;
  nameError: string;
}>();
const emit = defineEmits<{
  dismiss: [];
  'clear-name-error': [];
  save: [draft: TeamDraft];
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
const readingPhoto = ref(false);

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
  name.value = props.team?.name ?? props.club?.name ?? '';
  shortName.value = props.team?.shortName ?? '';
  readingLogo.value = false;
  federationId.value = props.ageGroups.find((g) => g.id === source?.ageGroupId)?.federationId ?? '';
  Object.assign(draft, {
    photo: source?.photo ?? null,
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
  emit('save', {
    ...draft,
    photo: draft.photo === (props.initial?.photo ?? null) ? undefined : draft.photo,
    ...(renamed ? { teamName, titleOverride: teamName, titlePrefix: '', titleSuffix: '' } : {}),
    shortNameOverride: renamed || enteredShortName !== props.team?.shortName
      ? enteredShortName || teamName
      : draft.shortNameOverride,
    branding: { ...draft.branding },
  });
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
        <IonItem v-if="isOpen">
          <ImageCropField kind="teamPhoto" :value="draft.photo ?? null" v-model:busy="readingPhoto"
            :disabled="saving" @change="draft.photo = $event" />
        </IonItem>
      </IonList>
      <IonNote v-if="!ageGroups.length">{{ t('ui.noAgeGroups') }}</IonNote>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || readingLogo || readingPhoto || !name.trim() || !draft.ageGroupId" @click="save">
        {{ saving ? t('ui.saving') : t('ui.save') }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
ion-modal.team-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
.name-error { color: var(--ion-color-danger); margin: .4rem 1rem .7rem; }
</style>
