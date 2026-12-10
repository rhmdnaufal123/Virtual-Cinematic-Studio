/* Virtual Cinematic Studio service worker (generated at build from pwa/sw-template.js). */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `vcs-${VERSION}`;
const SCOPE = self.registration.scope;
const INDEX = new URL('./index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(new URL(u, SCOPE).href, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vcs-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/** Network first for the page itself (so a new release is picked up), cache when offline. */
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(request), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
    if (res.ok) await cache.put(INDEX, res.clone());
    return res;
  } catch {
    return (await cache.match(INDEX)) || (await cache.match(new URL('./', SCOPE).href)) || Response.error();
  }
}

/** Cache first for build files, decoders and icons; anything else same-origin is cached on use. */
async function asset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic' && !request.headers.has('range')) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return; // other origins, backend /api outside scope
  const url = new URL(req.url);
  if (url.pathname.startsWith(new URL('./api/', SCOPE).pathname)) return; // backend API on the same server: never cached
  if (req.mode === 'navigate') event.respondWith(page(req));
  else event.respondWith(asset(req));
});

self.addEventListener('message', (event) => {
  if (event.data === 'version' && event.source) event.source.postMessage({ type: 'vcs-sw-version', version: VERSION });
});
