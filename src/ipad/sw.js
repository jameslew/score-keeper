// Service worker: keeps Score Keeper working offline. The app is one HTML file plus a
// manifest and icons; serve them from the cache, then refresh the cache in the
// background so the next launch gets any update. VERSION is set by build-ipad.js.
const VERSION = '/*VERSION*/';
const CACHE = `score-keeper-${VERSION}`;
const FILES = ['./', './index.html', './manifest.webmanifest', './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  // Only the app's own files; never the sync server's API (same address when served from the NAS).
  if (ev.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  ev.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(ev.request, {ignoreSearch: true});
      const net = fetch(ev.request)
        .then((res) => {
          if (res.ok) c.put(ev.request, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit ?? net;
    }),
  );
});
