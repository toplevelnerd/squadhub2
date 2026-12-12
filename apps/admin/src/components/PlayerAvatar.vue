<script setup lang="ts">
import { computed, ref } from 'vue';

const props = defineProps<{ firstName: string; lastName: string; portraitUrl?: string | null }>();
const failedUrl = ref<string | null>(null);
const initials = computed(() =>
  [props.firstName, props.lastName].map(name => Array.from(name.trim())[0] ?? '').join('').toLocaleUpperCase());
</script>

<template>
  <span class="player-avatar" aria-hidden="true">
    <img v-if="portraitUrl && failedUrl !== portraitUrl" :src="portraitUrl" alt="" loading="lazy"
      @error="failedUrl = portraitUrl" />
    <span v-else>{{ initials }}</span>
  </span>
</template>

<style scoped>
.player-avatar {
  width: 2.75rem; height: 2.75rem; flex: none; overflow: hidden; border-radius: 50%;
  display: inline-grid; place-items: center; background: var(--sh-canvas); color: var(--sh-muted);
  font-size: .875rem; font-weight: 700;
}
.player-avatar img { width: 100%; height: 100%; object-fit: cover; object-position: center 35%; }
</style>
