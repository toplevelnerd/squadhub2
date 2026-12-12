<script setup lang="ts">
import { ref } from 'vue';

defineProps<{ name: string; logoUrl?: string | null }>();
const failedUrl = ref<string | null>(null);
</script>

<template>
  <span class="club-mark small list-mark" aria-hidden="true">
    <img v-if="logoUrl && logoUrl !== failedUrl" :src="logoUrl" alt="" @error="failedUrl = logoUrl" />
    <span v-else>{{ name.trim().slice(0, 2).toUpperCase() }}</span>
  </span>
</template>

<style scoped>
.list-mark { background: var(--sh-canvas); color: var(--sh-muted); }
</style>
