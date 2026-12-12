<script setup lang="ts">
import { IonButton } from '@ionic/vue';
import { computed, onBeforeUnmount, ref, shallowRef, watchPostEffect } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  kind: 'logo' | 'portrait' | 'teamPhoto';
  value: string | null;
  profileLogo?: boolean;
  fallbackUrl?: string | null;
  disabled?: boolean;
  readonly?: boolean;
}>();
const busy = defineModel<boolean>('busy', { required: true });
const emit = defineEmits<{ change: [value: string | null] }>();
const { t } = useI18n({ useScope: 'global' });

const landscape = computed(() => props.kind === 'teamPhoto');
const formats = ['image/png', 'image/jpeg', 'image/webp'];
const width = 320;
const height = computed(() => landscape.value ? 180 : props.kind === 'logo' ? width : 400);
const portrait = computed(() => props.kind === 'portrait');

const input = ref<HTMLInputElement>();
const preview = ref<HTMLCanvasElement>();
const source = shallowRef<ImageBitmap>();
const loading = ref(false);
const error = ref(false);
const zoom = ref(1);
const x = ref(0);
const y = ref(0);
let selection = 0;
let drag: { id: number; clientX: number; clientY: number } | undefined;

function discardCrop() {
  selection += 1;
  source.value?.close();
  source.value = undefined;
  drag = undefined;
  busy.value = false;
  loading.value = false;
}

async function openFile(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = '';
  if (!file || props.disabled || props.readonly) return;

  discardCrop();
  const request = selection;
  error.value = false;
  busy.value = true;
  loading.value = true;
  try {
    if (!formats.includes(file.type)) throw new Error('Unsupported image type');
    const image = await createImageBitmap(file);
    if (request !== selection) {
      image.close();
      return;
    }
    zoom.value = 1;
    x.value = 0;
    y.value = 0;
    source.value = image;
    loading.value = false;
  } catch {
    if (request !== selection) return;
    error.value = true;
    discardCrop();
  }
}

function imageSize(image: ImageBitmap) {
  const fit = props.kind === 'logo' ? Math.min : Math.max;
  const scale = fit(width / image.width, height.value / image.height) * zoom.value;
  return { width: image.width * scale, height: image.height * scale };
}

function limitOffset(value: number, span: number, frame: number) {
  const limit = Math.max(0, (span - frame) / 2);
  return Math.min(limit, Math.max(-limit, value));
}

function move(dx: number, dy: number) {
  if (!source.value) return;
  const size = imageSize(source.value);
  x.value = limitOffset(x.value + dx, size.width, width);
  y.value = limitOffset(y.value + dy, size.height, height.value);
}

function setZoom(event: Event) {
  zoom.value = (event.target as HTMLInputElement).valueAsNumber;
  move(0, 0);
}

function draw(canvas: HTMLCanvasElement, image: ImageBitmap) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  const size = imageSize(image);
  const scale = canvas.width / width;
  context.setTransform(scale, 0, 0, canvas.height / height.value, 0, 0);
  context.clearRect(0, 0, width, height.value);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (width - size.width) / 2 + x.value,
    (height.value - size.height) / 2 + y.value, size.width, size.height);
}

watchPostEffect(() => {
  if (preview.value && source.value) draw(preview.value, source.value);
});
onBeforeUnmount(discardCrop);

function startDrag(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  const canvas = event.currentTarget as HTMLCanvasElement;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY };
}

function moveDrag(event: PointerEvent) {
  if (event.pointerId !== drag?.id) return;
  const canvas = event.currentTarget as HTMLCanvasElement;
  const bounds = canvas.getBoundingClientRect();
  move((event.clientX - drag.clientX) * width / bounds.width,
    (event.clientY - drag.clientY) * height.value / bounds.height);
  drag = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY };
}

function endDrag(event: PointerEvent) {
  if (event.pointerId === drag?.id) drag = undefined;
}

function applyCrop() {
  if (!source.value || props.disabled || props.readonly) return;
  const canvas = document.createElement('canvas');
  try {
    const sizes = landscape.value ? [1280, 1024, 800, 640, 480, 320] : [320, 256, 192, 128, 96, 64];
    const maxImageLength = landscape.value ? 524288 : 65536;
    for (const size of sizes) {
      canvas.width = size;
      canvas.height = Math.round(size * height.value / width);
      draw(canvas, source.value);
      const image = canvas.toDataURL('image/webp', 0.86);
      if (image.length <= maxImageLength) {
        emit('change', image);
        discardCrop();
        return;
      }
    }
    throw new Error('Image exceeds storage limit');
  } catch {
    error.value = true;
  }
}
</script>

<template>
  <div class="image-field" :class="{ 'profile-logo': profileLogo }" :aria-busy="loading">
    <span v-if="!profileLogo">{{ t(landscape ? 'ui.teamPhoto' : portrait ? 'ui.playerPhoto' : 'ui.logo') }}</span>
    <template v-if="source">
      <p class="crop-hint">{{ t('ui.imageCropHint') }}</p>
      <canvas ref="preview" class="crop-preview" :width="width" :height="height" tabindex="0"
        :aria-label="t('ui.imageCropPreview')" @pointerdown="startDrag" @pointermove="moveDrag"
        @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag"
        @keydown.left.prevent="move(-8, 0)" @keydown.right.prevent="move(8, 0)"
        @keydown.up.prevent="move(0, -8)" @keydown.down.prevent="move(0, 8)" />
      <label class="crop-zoom">
        {{ t('ui.imageZoom') }}
        <input type="range" min="1" max="5" step=".01" :value="zoom" @input="setZoom" />
      </label>
      <div class="image-actions">
        <IonButton type="button" size="small" :disabled="disabled || readonly" @click="applyCrop">
          {{ t('ui.applyImageCrop') }}
        </IonButton>
        <IonButton type="button" size="small" fill="clear" @click="discardCrop">
          {{ t('ui.cancel') }}
        </IonButton>
      </div>
    </template>
    <template v-else>
      <img v-if="value || fallbackUrl" class="saved-image" :class="{ portrait, landscape }" :src="value || fallbackUrl || undefined"
        :alt="t(landscape ? 'ui.teamPhoto' : portrait ? 'ui.playerPhoto' : 'ui.logo')" />
      <div v-if="!readonly" class="image-actions">
        <input ref="input" type="file" :accept="formats.join(',')" hidden :disabled="disabled || loading" @change="openFile" />
        <IonButton type="button" size="small" fill="outline" :disabled="disabled || loading" @click="input?.click()">
          {{ t(landscape ? 'ui.uploadTeamPhoto' : portrait ? 'ui.uploadPlayerPhoto' : 'ui.uploadLogo') }}
        </IonButton>
        <IonButton v-if="value" type="button" size="small" fill="clear" :disabled="disabled || loading"
          @click="error = false; emit('change', null)">
          {{ t(landscape ? 'ui.removeTeamPhoto' : portrait ? 'ui.removePlayerPhoto' : 'ui.noLogo') }}
        </IonButton>
        <slot v-if="!loading" />
      </div>
    </template>
    <p v-if="error" class="image-error" role="alert">{{ t('ui.logoReadFailed') }}</p>
  </div>
</template>

<style scoped>
.image-field { display: grid; justify-items: start; gap: .5rem; min-width: 0; padding: .65rem 0; }
.saved-image { width: 5rem; height: 5rem; object-fit: contain; }
.profile-logo { width: 100%; justify-items: center; }
.profile-logo .saved-image { width: min(8rem, 100%); height: 8rem; }
.saved-image.portrait { width: 7rem; height: 8.75rem; object-fit: cover; border-radius: .6rem; }
.saved-image.landscape { width: min(100%, 40rem); height: auto; aspect-ratio: 16 / 9; object-fit: contain; border-radius: .6rem; }
.crop-preview {
  display: block;
  width: min(100%, 14rem);
  height: auto;
  touch-action: none;
  cursor: grab;
  border: 1px solid var(--ion-color-step-200, #a9adb4);
  border-radius: .5rem;
  background: var(--ion-color-step-100, #eef0f3);
}
.crop-preview:active { cursor: grabbing; }
.crop-hint, .image-error { margin: 0; font-size: .875rem; }
.crop-hint { color: var(--ion-color-medium); }
.image-error { color: var(--ion-color-danger); }
.crop-zoom, .image-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .65rem; }
.crop-zoom input { min-height: 2rem; max-width: 100%; }
</style>
