<script setup lang="ts">
import { ref } from 'vue';
import { IonButton, IonItem } from '@ionic/vue';
import { useI18n } from 'vue-i18n';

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
const error = ref(false);

async function readLogo(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  error.value = false;
  reading.value = true;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Unsupported image');
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      for (const size of [320, 240, 160, 112, 80, 56]) {
        const scale = Math.min(1, size / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const logo = canvas.toDataURL('image/webp', 0.85);
        if (logo.length <= 65536) {
          emit('logo', logo);
          return;
        }
      }
      throw new Error('Logo exceeds storage limit');
    } finally {
      image.close();
    }
  } catch {
    error.value = true;
  } finally {
    reading.value = false;
  }
}

function colorValue(event: Event) {
  return (event.target as HTMLInputElement).value;
}
</script>

<template>
  <IonItem>
    <div class="branding-field">
      <span>{{ t('ui.logo') }}</span>
      <img v-if="props.logoUrl" class="logo-preview" :src="props.logoUrl" :alt="t('ui.logo')" />
      <label class="logo-upload">
        {{ t('ui.uploadLogo') }}
        <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="props.disabled || reading" @change="readLogo" />
      </label>
      <div class="branding-actions">
        <IonButton v-if="props.logoUrl" fill="clear" size="small" :disabled="props.disabled || reading"
          @click="emit('logo', null)">{{ t('ui.noLogo') }}</IonButton>
        <IonButton v-if="props.inheritLogo" fill="clear" size="small" :disabled="props.disabled || reading"
          @click="emit('reset-logo')">{{ t('ui.inheritLogo') }}</IonButton>
      </div>
      <p v-if="error" role="alert">{{ t('ui.logoReadFailed') }}</p>
    </div>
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
.logo-preview { width: 5rem; height: 5rem; object-fit: contain; }
.logo-upload { display: grid; gap: .35rem; }
.logo-upload input { max-width: 100%; }
.branding-actions, .color-label { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
.branding-actions:empty { display: none; }
.color-label input { width: 3rem; height: 2.25rem; cursor: pointer; }
.branding-field p { margin: 0; color: var(--ion-color-danger); }
</style>
