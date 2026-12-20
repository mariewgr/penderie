// Les modèles de détourage sont gardés sur l'appareil ; le reste vient du réseau, avec repli hors ligne.
const C = 'penderie-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/seed/')) return;
  const save = r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(x => x.put(e.request, c))); } return r; };
  e.respondWith(u.pathname.includes('/m/')
    ? caches.match(e.request).then(h => h || fetch(e.request).then(save))
    : fetch(e.request).then(save).catch(() => caches.match(e.request).then(h => h || Response.error())));
});
