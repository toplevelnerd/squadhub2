<script setup lang="ts">
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
  IonItem, IonList, IonInput, IonSelect, IonSelectOption, IonNote,
} from '@ionic/vue';
import { reactive, watch } from 'vue';
import type { AgeGroup, TeamDraft, InheritanceMode } from '../services/catalogApi.js';

const props = defineProps<{
  isOpen: boolean;
  isNew: boolean;
  initial: TeamDraft | null;
  ageGroups: AgeGroup[];
  saving: boolean;
}>();
const emit = defineEmits<{
  dismiss: [];
  save: [draft: TeamDraft];
}>();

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

watch(() => [props.isOpen, props.initial] as const, () => {
  if (!props.isOpen) return;
  const source = props.initial;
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
  <IonModal :is-open="isOpen" @didDismiss="emit('dismiss')">
    <IonHeader>
      <IonToolbar>
        <IonTitle>{{ isNew ? 'Team anlegen' : 'Team bearbeiten' }}</IonTitle>
        <IonButtons slot="end"><IonButton @click="emit('dismiss')">Abbrechen</IonButton></IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <p class="helper">Der Anzeigename setzt sich aus Verein, Altersklasse und Teamname zusammen, etwa Dornbirn Lions U16 Pride.</p>
      <IonList>
        <IonItem>
          <IonSelect label="Altersklasse" label-placement="stacked" :value="draft.ageGroupId"
            @ionChange="draft.ageGroupId = String($event.detail.value ?? '')">
            <IonSelectOption v-for="age in ageGroups" :key="age.id" :value="age.id">{{ age.label }} ({{ age.code }})</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem>
          <IonInput label="Teamname" label-placement="stacked" placeholder="z. B. Pride"
            :maxlength="200" :value="draft.teamName"
            @ionInput="draft.teamName = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem><IonInput label="Präfix" label-placement="stacked" :value="draft.titlePrefix" @ionInput="draft.titlePrefix = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Suffix" label-placement="stacked" :value="draft.titleSuffix" @ionInput="draft.titleSuffix = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Abweichender Anzeigename (optional)" label-placement="stacked" :value="draft.titleOverride" @ionInput="draft.titleOverride = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Abweichender Kurzname (optional)" label-placement="stacked" :value="draft.shortNameOverride" @ionInput="draft.shortNameOverride = String($event.detail.value ?? '')" /></IonItem>
        <IonItem>
          <IonSelect label="Logo" label-placement="stacked" :value="draft.branding.logoMode"
            @ionChange="updateMode('logoMode', $event.detail.value)">
            <IonSelectOption value="inherit">Clublogo erben</IonSelectOption>
            <IonSelectOption value="override">Eigenes Logo</IonSelectOption>
            <IonSelectOption value="clear">Kein Logo</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.logoMode === 'override'">
          <IonInput label="Teamlogo-URL" label-placement="stacked" type="url" :value="draft.branding.logoUrl"
            @ionInput="draft.branding.logoUrl = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem>
          <IonSelect label="Primärfarbe" label-placement="stacked" :value="draft.branding.primaryColorMode"
            @ionChange="updateMode('primaryColorMode', $event.detail.value)">
            <IonSelectOption value="inherit">Clubfarbe erben</IonSelectOption>
            <IonSelectOption value="override">Eigene Farbe</IonSelectOption>
            <IonSelectOption value="clear">Keine Farbe</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.primaryColorMode === 'override'">
          <IonInput label="Team-Primärfarbe (#RRGGBB)" label-placement="stacked" :value="draft.branding.primaryColor"
            @ionInput="draft.branding.primaryColor = String($event.detail.value ?? '')" />
        </IonItem>
        <IonItem>
          <IonSelect label="Sekundärfarbe" label-placement="stacked" :value="draft.branding.secondaryColorMode"
            @ionChange="updateMode('secondaryColorMode', $event.detail.value)">
            <IonSelectOption value="inherit">Clubfarbe erben</IonSelectOption>
            <IonSelectOption value="override">Eigene Farbe</IonSelectOption>
            <IonSelectOption value="clear">Keine Farbe</IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem v-if="draft.branding.secondaryColorMode === 'override'">
          <IonInput label="Team-Sekundärfarbe (#RRGGBB)" label-placement="stacked" :value="draft.branding.secondaryColor"
            @ionInput="draft.branding.secondaryColor = String($event.detail.value ?? '')" />
        </IonItem>
      </IonList>
      <IonNote v-if="!ageGroups.length">Noch keine Altersklassen für die Sportart vorhanden.</IonNote>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || !draft.ageGroupId" @click="save">
        {{ saving ? 'Speichern …' : 'Speichern' }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
.helper { color: var(--ion-color-medium); line-height: 1.5; }
</style>
