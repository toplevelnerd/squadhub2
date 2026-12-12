<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { request } from '../services/catalogApi.js';
import ImageCropField from './ImageCropField.vue';

const props = defineProps<{ clubId: string; teamId: string; opponent?: boolean; editable: boolean; banner?: boolean }>();
const { t } = useI18n({ useScope: 'global' });
const collection = props.opponent ? 'opponent-teams' : 'teams';
const path = '/api/v1/admin/clubs/' + encodeURIComponent(props.clubId) + '/' + collection + '/' + encodeURIComponent(props.teamId) + '/photo';
const photo = ref<string | null>(null);
const loaded = ref(false);
const saving = ref(false);
const cropping = ref(false);
const error = ref('');

async function load() {
  error.value = '';
  try {
    photo.value = (await request<{ photo: string | null }>(path)).photo;
    loaded.value = true;
  } catch {
    error.value = 'ui.teamPhotoLoadFailed';
  }
}
onMounted(load);
async function save(value: string | null) {
  saving.value = true;
  error.value = '';
  try {
    await request(path, 'PUT', { photo: value });
    photo.value = value;
  } catch {
    error.value = 'ui.teamPhotoSaveFailed';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="error || (loaded && (editable || photo))" class="team-photo" :aria-busy="saving">
    <img v-if="banner && photo" class="team-banner" :src="photo" :alt="t('ui.teamPhoto')" />
    <ImageCropField v-else-if="loaded && !banner" kind="teamPhoto" :value="photo" v-model:busy="cropping"
      :readonly="!editable" :disabled="saving" @change="save" />
    <p v-if="error" class="notice danger" role="alert">{{ t(error) }}
      <button v-if="!loaded" type="button" @click="load">{{ t('ui.reloadData') }}</button>
    </p>
  </div>
</template>

<style scoped>
.team-banner { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: contain; }
</style>
