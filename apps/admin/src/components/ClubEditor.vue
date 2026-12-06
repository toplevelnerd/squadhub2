<script setup lang="ts">
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton,
  IonContent, IonList, IonItem, IonInput, IonSelect, IonSelectOption,
} from '@ionic/vue';
import { reactive, ref, watch } from 'vue';
import type { Club, ClubDraft, SportType } from '../services/catalogApi.js';

const props = defineProps<{
  isOpen: boolean;
  club: Club | null;
  sports: SportType[];
  saving: boolean;
}>();
const emit = defineEmits<{
  dismiss: [];
  save: [payload: { sportTypeId: string; draft: ClubDraft }];
}>();

const sportTypeId = ref('');
const draft = reactive<ClubDraft>({
  name: '', shortName: '', logoUrl: '', primaryColor: '', secondaryColor: '',
});

watch(() => [props.isOpen, props.club] as const, () => {
  if (!props.isOpen) return;
  Object.assign(draft, {
    name: props.club?.name ?? '',
    shortName: props.club?.shortName ?? '',
    logoUrl: props.club?.logoUrl ?? '',
    primaryColor: props.club?.primaryColor ?? '',
    secondaryColor: props.club?.secondaryColor ?? '',
  });
  sportTypeId.value = props.sports.find((s) => s.code === props.club?.sportCode)?.id ?? '';
}, { immediate: true });

function save() {
  emit('save', { sportTypeId: sportTypeId.value, draft: { ...draft } });
}
</script>

<template>
  <IonModal :is-open="isOpen" @didDismiss="emit('dismiss')">
    <IonHeader>
      <IonToolbar>
        <IonTitle>{{ club ? 'Club bearbeiten' : 'Club anlegen' }}</IonTitle>
        <IonButtons slot="end">
          <IonButton @click="emit('dismiss')">Abbrechen</IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <p class="helper">Clubname, Logo und Farben werden von Teams standardmäßig dynamisch geerbt.</p>
      <IonList>
        <IonItem v-if="!club">
          <IonSelect label="Sportart" label-placement="stacked" :value="sportTypeId"
            @ionChange="sportTypeId = String($event.detail.value ?? '')">
            <IonSelectOption v-for="sport in sports" :key="sport.id" :value="sport.id">
              {{ sport.label }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem><IonInput label="Clubname" label-placement="stacked" :value="draft.name" @ionInput="draft.name = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Kurzname" label-placement="stacked" :value="draft.shortName" @ionInput="draft.shortName = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Logo-URL" label-placement="stacked" type="url" :value="draft.logoUrl" @ionInput="draft.logoUrl = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Primärfarbe (#RRGGBB)" label-placement="stacked" :value="draft.primaryColor" @ionInput="draft.primaryColor = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput label="Sekundärfarbe (#RRGGBB)" label-placement="stacked" :value="draft.secondaryColor" @ionInput="draft.secondaryColor = String($event.detail.value ?? '')" /></IonItem>
      </IonList>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || !draft.name.trim() || (!club && !sportTypeId)" @click="save">
        {{ saving ? 'Speichern …' : 'Speichern' }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
.helper { color: var(--ion-color-medium); line-height: 1.5; }
</style>
