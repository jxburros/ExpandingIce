// Offline shell: network-first for the page, cache-first for hashed assets.
const CACHE = 'expandingice-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return
  const hashed = /\/assets\//.test(req.url)
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    if (hashed) { const hit = await cache.match(req); if (hit) return hit }
    try { const res = await fetch(req); if (res.ok) cache.put(req, res.clone()); return res }
    catch (err) { const hit = await cache.match(req); if (hit) return hit; throw err }
  })())
})
