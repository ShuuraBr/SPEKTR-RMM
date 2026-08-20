// Minimal service worker — just enough for PWA installability.
//
// Deliberately does NOT cache API responses or app navigation: this is a
// live ops dashboard (machine status, telemetry, RDP). Serving stale data
// from cache when a technician is offline would be actively misleading,
// worse than just failing the request. Only static, content-hashed
// assets (icons, Next.js build chunks) are safe to cache-first.

const CACHE_NAME = 'spektr-static-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icon-') ||
    url.pathname === '/manifest.webmanifest';

  if (!isStaticAsset) return; // let everything else (API, navigation) go straight to network

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
        }
        return res;
      });
    })
  );
});
