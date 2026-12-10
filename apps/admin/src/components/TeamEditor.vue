<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
  IonItem, IonList, IonInput, IonSelect, IonSelectOption, IonNote,
} from '@ionic/vue';
import { computed, reactive, ref, watch } from 'vue';
import type { AgeGroup, TeamDraft, InheritanceMode } from '../services/catalogApi.js';

const { t } = useI18n({ useScope: 'global' });

const props = defineProps<{
  isOpen: boolean;
  isNew: boolean;
  initial: TeamDraft | null;
  clubName: string;
  ageGroups: AgeGroup[];
  saving: boolean;
}>();
const emit = defineEmits<{
  dismiss: [];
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
const displayName = computed(() => {
  const ageGroup = props.ageGroups.find((group) => group.id === draft.ageGroupId);
  if (!ageGroup) return '';
  return draft.titleOverride.trim() ||
    [draft.titlePrefix, props.clubName, ageGroup.label, draft.teamName, draft.titleSuffix]
      .map((part) => part.trim()).filter(Boolean).join(' ');
});

watch(() => [props.isOpen, props.initial] as const, () => {
  if (!props.isOpen) return;
  const source = props.initial;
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

function updateMode(key: 'logoMode' | 'primaryColorMode' | 'secondaryColorMode', value: unknown) {
  draft.branding[key] = String(value) as InheritanceMode;
}
function save() {
  emit('save', { ...draft, branding: { ...draft.branding } });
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
      <p class="helper">{{ t('ui.teamNameHint') }}</p>
      <p v-if="displayName" aria-live="polite">
        {{ t('ui.teamNamePreview') }} <strong>{{ displayName }}</strong>
      </p>
      <IonNote v-if="initial && !ageGroups.find((g) => g.id === initial?.ageGroupId)?.federationId">{{ t('ui.federationPending') }}</IonNote>
      <IonList>
        <IonItem>
          <IonSelect :label="t('ui.federation')" label-placement="stacked" :value="federationId"
            :disabled="saving || Boolean(initial && ageGroups.find((g) => g.id === initial?.ageGroupId)?.federationId)"
            @ionChange="chooseFederation(String($event.detail.value ?? ''))">
            <IonSelectOption v-for="f in federationOptions" :key="f.id" :value="f.id">{{ f.name }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonSelect :label="t('ui.ageGroup')" label-placement="stacked" :value="draft.ageGroupId"
            @ionChange="draft.ageGroupId = String($event.detail.value ?? '')">
            <IonSelectOption v-for="age in selectableGroups" :key="age.id" :value="age.id">{{ age.label }} ({{ age.code }})</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonInput :label="t('ui.teamName')" label-placement="stacked" :placeholder="t('ui.teamExample')"
            :maxlength="200" :value="draft.teamName"
            @ionInput="draft.teamName = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem><IonInput :label="t('ui.prefix')" label-placement="stacked" :value="draft.titlePrefix" @ionInput="draft.titlePrefix = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.suffix')" label-placement="stacked" :value="draft.titleSuffix" @ionInput="draft.titleSuffix = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.displayOverride')" label-placement="stacked" :value="draft.titleOverride" @ionInput="draft.titleOverride = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.shortOverride')" label-placement="stacked" :value="draft.shortNameOverride" @ionInput="draft.shortNameOverride = String($event.detail.value ?? '')" /></IonItem>
        <IonItem>
          <IonSelect :label="t('ui.logo')" label-placement="stacked" :value="draft.branding.logoMode"
            @ionChange="updateMode('logoMode', $event.detail.value)">
            <IonSelectOption value="inherit">{{ t('ui.inheritLogo') }}</IonSelectOption>
            <IonSelectOption value="override">{{ t('ui.ownLogo') }}</IonSelectOption>
            <IonSelectOption value="clear">{{ t('ui.noLogo') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.logoMode === 'override'">
          <IonInput :label="t('ui.teamLogoUrl')" label-placement="stacked" type="url" :value="draft.branding.logoUrl"
            @ionInput="draft.branding.logoUrl = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem>
          <IonSelect :label="t('ui.primaryColor')" label-placement="stacked" :value="draft.branding.primaryColorMode"
            @ionChange="updateMode('primaryColorMode', $event.detail.value)">
            <IonSelectOption value="inherit">{{ t('ui.inheritClubColor') }}</IonSelectOption>
            <IonSelectOption value="override">{{ t('ui.ownColor') }}</IonSelectOption>
            <IonSelectOption value="clear">{{ t('ui.noColor') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.primaryColorMode === 'override'">
          <IonInput :label="t('ui.teamPrimaryColor')" label-placement="stacked" :value="draft.branding.primaryColor"
            @ionInput="draft.branding.primaryColor = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem>
          <IonSelect :label="t('ui.secondaryColor')" label-placement="stacked" :value="draft.branding.secondaryColorMode"
            @ionChange="updateMode('secondaryColorMode', $event.detail.value)">
            <IonSelectOption value="inherit">{{ t('ui.inheritClubColor') }}</IonSelectOption>
            <IonSelectOption value="override">{{ t('ui.ownColor') }}</IonSelectOption>
            <IonSelectOption value="clear">{{ t('ui.noColor') }}</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.secondaryColorMode === 'override'">
          <IonInput :label="t('ui.teamSecondaryColor')" label-placement="stacked" :value="draft.branding.secondaryColor"
            @ionInput="draft.branding.secondaryColor = String($event.detail.value ?? '')" />
        </IonItem>
      </IonList>
      <IonNote v-if="!ageGroups.length">{{ t('ui.noAgeGroups') }}</IonNote>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || !draft.ageGroupId" @click="save">
        {{ saving ? t('ui.saving') : t('ui.save') }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
ion-modal.team-editor { --width: 100%; --height: 100%; --max-width: 100%; --max-height: 100%; --border-radius: 0; }
.helper { color: var(--ion-color-medium); line-height: 1.5; }
</style>
