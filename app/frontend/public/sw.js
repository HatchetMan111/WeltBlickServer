/* WeltBlick Service Worker – App-Shell offline, API & Tiles nie cachen. */
const CACHE = 'weltblick-shell-v1.5.0';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon-180.png',
];

// Beim Installieren neben der festen Shell auch die aktuell von index.html
// referenzierten (gehashten) JS/CSS-Chunks mitcachen. Sonst wäre die App nach
// dem allerersten Online-Besuch offline leer, weil der Service Worker die
// ersten Asset-Requests noch nicht abfängt.
async function precacheShell() {
  const cache = await caches.open(CACHE);
  const urls = new Set(SHELL);
  try {
    const response = await fetch('/', { cache: 'no-cache' });
    if (response.ok) {
      const copy = response.clone();
      const html = await response.text();
      for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
        urls.add(match[1]);
      }
      await cache.put('/', copy);
    }
  } catch { /* offline: dann bleibt nur die feste Shell */ }
  await Promise.allSettled(
    [...urls].filter((url) => url !== '/').map((url) => cache.add(url))
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;          // Kartenkacheln etc. nie anfassen
  if (url.pathname.startsWith('/api/') || url.pathname === '/health') return; // immer live

  // Navigationen: network-first, offline auf gecachte Shell zurückfallen
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          if (response.ok) caches.open(CACHE).then((cache) => cache.put('/', copy));
          return response;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error()))
    );
    return;
  }

  // Statische Assets: cache-first mit Netz-Fallback und Runtime-Cache
  const isStatic = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')
    || url.pathname.startsWith('/models/') || url.pathname.startsWith('/draco/')
    || url.pathname === '/manifest.webmanifest' || url.pathname === '/favicon.svg';
  if (isStatic) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});
