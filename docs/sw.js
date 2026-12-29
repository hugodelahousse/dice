// Serves loaded Dice So Nice packs at the paths Foundry would use (modules/<id>/...), so a pack's own
// relative imports and asset paths work unchanged. modules/dice-so-nice/api.js is our API stand-in.
const CACHE = 'dsn-packs-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const base = new URL(self.registration.scope);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname + 'modules/')) return;
  const rel = url.pathname.slice(base.pathname.length); // modules/<id>/...
  if (rel === 'modules/dice-so-nice/libs/three.module.min.js') {
    const three = new URL('vendor/three.module.js', base);
    event.respondWith(new Response(`export * from ${JSON.stringify(three.href)};`, { headers: { 'Content-Type': 'text/javascript' } }));
    return;
  }
  if (rel === 'modules/dice-so-nice/api.js') {
    event.respondWith(fetch(new URL('js/dsn/api.js', base)));
    return;
  }
  event.respondWith(
    caches.open(CACHE).then((c) => c.match(url.origin + url.pathname)).then((r) => r || new Response('Not in a loaded pack: ' + rel, { status: 404 }))
  );
});
