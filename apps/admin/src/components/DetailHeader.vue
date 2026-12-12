<script setup lang="ts">
import { IonButton, IonButtons, IonIcon, IonToolbar } from '@ionic/vue';
import { arrowBackOutline, pencilOutline } from 'ionicons/icons';
import { useI18n } from 'vue-i18n';

const { t } = useI18n({ useScope: 'global' });
defineProps<{ title: string; editLabel?: string; disabled?: boolean; hideTitle?: boolean }>();
const emit = defineEmits<{ back: []; edit: [] }>();
</script>

<template>
  <IonToolbar class="detail-toolbar">
    <IonButtons slot="start">
      <IonButton :aria-label="t('ui.back')" :disabled="disabled" @click="emit('back')">
        <IonIcon slot="icon-only" :icon="arrowBackOutline" aria-hidden="true" />
      </IonButton>
    </IonButtons>
    <div class="detail-title">
      <slot name="leading" />
      <h1 v-if="!hideTitle" :title="title">{{ title }}</h1>
      <IonButton v-if="editLabel" fill="clear" :aria-label="editLabel" :disabled="disabled" @click="emit('edit')">
        <IonIcon slot="icon-only" :icon="pencilOutline" aria-hidden="true" />
      </IonButton>
    </div>
    <IonButtons v-if="$slots.actions" slot="end"><slot name="actions" /></IonButtons>
  </IonToolbar>
</template>

<style scoped>
.detail-toolbar { --min-height: 64px; --padding-start: 14px; --padding-end: 20px; }
.detail-title { display: flex; align-items: center; gap: .45rem; min-width: 0; }
.detail-title h1 {
  min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 1rem; font-weight: 750; line-height: 1.25; letter-spacing: -.02em;
}
.detail-toolbar ion-button { --color: var(--sh-orange-ink); min-width: 44px; min-height: 44px; }
.detail-title ion-button { flex: none; margin: 0; }
.detail-toolbar ion-button ion-icon { font-size: 20px; }
@media (max-width: 599px) {
  .detail-toolbar { --min-height: 54px; --padding-start: 2px; --padding-end: 7px; }
}
</style>
