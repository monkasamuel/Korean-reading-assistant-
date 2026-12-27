// The dictionary is large and rarely changes, so it is served from the cache; bump DICT after rebuilding it.
// Everything else goes to the network first, so a push shows up on the next open, with the cache as offline copy.
const APP = 'app', DICT = 'dict-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'recognize.js', 'net.js', 'weights.js', 'hangul.js', 'jamo.js', 'learned.js', 'letters.js', 'dictionary.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(FILES))
  .then(() => caches.open(DICT)).then(async c => await c.match('dict.json') || c.add('dict.json')).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('dict-') && k !== DICT).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isDict = url.pathname.endsWith('/dict.json');
  e.respondWith((async () => {
    const cache = await caches.open(isDict ? DICT : APP);
    const hit = await cache.match(e.request);
    if (isDict && hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) { if (hit) return hit; throw err; }
  })());
});
