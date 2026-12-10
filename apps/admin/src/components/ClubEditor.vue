<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import {
  IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton,
  IonContent, IonList, IonItem, IonInput, IonSelect, IonSelectOption,
} from '@ionic/vue';
import { reactive, ref, watch } from 'vue';
import BrandingFields from './BrandingFields.vue';
import type { Club, ClubDraft, SportType } from '../services/catalogApi.js';

const { t } = useI18n({ useScope: 'global' });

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
const readingLogo = ref(false);
const draft = reactive<ClubDraft>({
  name: '', shortName: '', logoUrl: '', primaryColor: '', secondaryColor: '',
});

watch(() => [props.isOpen, props.club] as const, () => {
  if (!props.isOpen) return;
  readingLogo.value = false;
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
  <IonModal class="club-editor" :is-open="isOpen" @didDismiss="emit('dismiss')">
    <IonHeader>
      <IonToolbar>
        <IonTitle>{{ club ? t('ui.clubEdit') : t('ui.clubAdd') }}</IonTitle>
        <IonButtons slot="end">
          <IonButton @click="emit('dismiss')">{{ t('ui.cancel') }}</IonButton>
        </IonButtons>
      </IonToolbar>
    </IonHeader>
    <IonContent class="ion-padding">
      <p class="helper">{{ t('ui.clubBrandInheritance') }}</p>
      <IonList>
        <IonItem v-if="!club">
          <IonSelect :label="t('ui.sport')" label-placement="stacked" :value="sportTypeId"
            @ionChange="sportTypeId = String($event.detail.value ?? '')">
            <IonSelectOption v-for="sport in sports" :key="sport.id" :value="sport.id">
              {{ sport.label }}
            </IonSelectOption>
          </IonSelect>
        </IonItem>
        <IonItem><IonInput :label="t('ui.clubName')" label-placement="stacked" :value="draft.name" @ionInput="draft.name = String($event.detail.value ?? '')" /></IonItem>
        <IonItem><IonInput :label="t('ui.clubShortName')" label-placement="stacked" :value="draft.shortName" @ionInput="draft.shortName = String($event.detail.value ?? '')" /></IonItem>
        <BrandingFields v-if="isOpen" v-model:reading="readingLogo" :disabled="saving"
          :logo-url="draft.logoUrl || null" :primary-color="draft.primaryColor || null"
          :secondary-color="draft.secondaryColor || null" :primary-label="t('ui.primaryColor')"
          :secondary-label="t('ui.secondaryColor')" @logo="draft.logoUrl = $event ?? ''"
          @primary="draft.primaryColor = $event ?? ''" @secondary="draft.secondaryColor = $event ?? ''" />
      </IonList>
      <IonButton expand="block" class="ion-margin-top"
        :disabled="saving || readingLogo || !draft.name.trim() || (!club && !sportTypeId)" @click="save">
        {{ saving ? t('ui.saving') : t('ui.save') }}
      </IonButton>
    </IonContent>
  </IonModal>
</template>

<style scoped>
.helper { color: var(--ion-color-medium); line-height: 1.5; }
</style>
