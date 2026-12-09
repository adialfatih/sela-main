// Cendana Sports Center service worker: makes the site installable and keeps the shell usable on a weak connection.
// Booking data (/api/) always comes from the network and is never cached.
const CACHE = 'csc-v1';
self.addEventListener('install', event => { self.skipWaiting(); });
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const media = /^\/(fonts|brand|katalog|aksi)\//.test(url.pathname);
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (media) {
      // Images and fonts: cache first.
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    }
    // Pages, scripts and styles: network first so updates show at once, cache as fallback offline.
    try {
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    } catch (error) {
      return (await cache.match(request)) || (request.mode === 'navigate' && await cache.match('/')) || Response.error();
    }
  })());
});
