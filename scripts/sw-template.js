// Service worker: makes the installed app work with no network.
// Precaches the app shell and the built-in content packs, then serves
// from cache first and refreshes the cache in the background.
// scripts/build-sw.js fills in VERSION and ASSETS from the built dist/ folder;
// tests/packs-and-offline.test.js checks the list covers every shipped file.

const VERSION = '__VERSION__';
const ASSETS = __ASSETS__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: true })
      ?? (req.mode === 'navigate' ? await cache.match('index.html') : undefined);
    const refresh = fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })
      .catch(() => undefined);
    if (cached) {
      event.waitUntil(refresh);
      return cached;
    }
    return (await refresh) ?? new Response('Offline and not cached.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  })());
});
