<script setup lang="ts">
import { IonButton, IonItem } from '@ionic/vue';
import { useI18n } from 'vue-i18n';
import ImageCropField from './ImageCropField.vue';

const props = defineProps<{
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  primaryLabel: string;
  secondaryLabel: string;
  inheritLogo?: boolean;
  inheritPrimary?: boolean;
  inheritSecondary?: boolean;
  disabled?: boolean;
}>();
const reading = defineModel<boolean>('reading', { required: true });
const emit = defineEmits<{
  logo: [value: string | null];
  primary: [value: string | null];
  secondary: [value: string | null];
  'reset-logo': [];
  'reset-primary': [];
  'reset-secondary': [];
}>();
const { t } = useI18n({ useScope: 'global' });
function colorValue(event: Event) {
  return (event.target as HTMLInputElement).value;
}
</script>

<template>
  <IonItem>
    <ImageCropField v-model:busy="reading" kind="logo" :value="props.logoUrl" :disabled="props.disabled"
      @change="emit('logo', $event)">
      <IonButton v-if="props.inheritLogo" type="button" fill="clear" size="small" :disabled="props.disabled"
        @click="emit('reset-logo')">{{ t('ui.inheritLogo') }}</IonButton>
    </ImageCropField>
  </IonItem>
  <IonItem>
    <div class="branding-field">
      <label class="color-label">
        {{ props.primaryLabel }}
        <input type="color" :value="props.primaryColor ?? '#283a52'" :disabled="props.disabled"
          @input="emit('primary', colorValue($event))" />
        <span>{{ props.primaryColor ?? t('ui.noColor') }}</span>
      </label>
      <div class="branding-actions">
        <IonButton v-if="props.primaryColor" fill="clear" size="small" :disabled="props.disabled"
          @click="emit('primary', null)">{{ t('ui.noColor') }}</IonButton>
        <IonButton v-if="props.inheritPrimary" fill="clear" size="small" :disabled="props.disabled"
          @click="emit('reset-primary')">{{ t('ui.inheritClubColor') }}</IonButton>
      </div>
    </div>
  </IonItem>
  <IonItem>
    <div class="branding-field">
      <label class="color-label">
        {{ props.secondaryLabel }}
        <input type="color" :value="props.secondaryColor ?? '#283a52'" :disabled="props.disabled"
          @input="emit('secondary', colorValue($event))" />
        <span>{{ props.secondaryColor ?? t('ui.noColor') }}</span>
      </label>
      <div class="branding-actions">
        <IonButton v-if="props.secondaryColor" fill="clear" size="small" :disabled="props.disabled"
          @click="emit('secondary', null)">{{ t('ui.noColor') }}</IonButton>
        <IonButton v-if="props.inheritSecondary" fill="clear" size="small" :disabled="props.disabled"
          @click="emit('reset-secondary')">{{ t('ui.inheritClubColor') }}</IonButton>
      </div>
    </div>
  </IonItem>
</template>

<style scoped>
.branding-field { display: grid; gap: .45rem; min-width: 0; padding: .65rem 0; }
.branding-actions, .color-label { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
.branding-actions:empty { display: none; }
.color-label input { width: 3rem; height: 2.25rem; cursor: pointer; }
</style>
