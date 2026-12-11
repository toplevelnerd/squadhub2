import { onMounted, onUnmounted, ref } from 'vue';

const releaseSha = /^[a-f0-9]{40}$/;
const checkInterval = 5 * 60 * 1000;

export function useAppUpdate() {
  const updateAvailable = ref(false);
  const loadedSha = document.querySelector<HTMLMetaElement>('meta[name="squadhub-release"]')?.content;
  let interval: number | undefined;
  let request: AbortController | undefined;

  async function check() {
    if (request || document.hidden || !navigator.onLine) return;

    const controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch('/deployment.json', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) return;

      const release: { sha?: unknown } | null = await response.json();
      if (typeof release?.sha === 'string' && releaseSha.test(release.sha)) {
        updateAvailable.value = release.sha !== loadedSha;
      }
    } catch {
      // An interrupted check can be retried when the app returns to the foreground.
    } finally {
      window.clearTimeout(timeout);
      request = undefined;
    }
  }

  if (loadedSha && releaseSha.test(loadedSha)) {
    onMounted(() => {
      void check();
      interval = window.setInterval(check, checkInterval);
      window.addEventListener('focus', check);
      window.addEventListener('online', check);
      document.addEventListener('visibilitychange', check);
    });
    onUnmounted(() => {
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      request?.abort();
    });
  }

  return { updateAvailable, updateApp: () => window.location.reload() };
}
