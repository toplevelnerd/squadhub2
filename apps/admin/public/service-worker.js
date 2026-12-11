const CACHE = 'squadhub2-app-shell-v1';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icons/squadhub.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // No caching of authenticated or future private API reads.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/health/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(async () =>
      (await caches.match('/index.html')) || Response.error()));
    return;
  }
  if (!['style', 'script', 'image', 'font'].includes(request.destination) &&
    !SHELL.includes(url.pathname)) return;
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((network) => {
      if (network.ok) {
        const copy = network.clone();
        void caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return network;
    })),
  );
});
