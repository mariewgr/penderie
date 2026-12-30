// L'app est gardée sur l'appareil dès l'installation, pour s'ouvrir hors ligne. Le réseau passe d'abord ;
// s'il échoue ou traîne, on sert la copie. Les modèles de détourage (/m/) ne sont chargés qu'une fois.
const C = 'penderie-1', SLOW = 5000;
const SHELL = ['./', 'app.css', 'config.js', 'app.js', 'store.js', 'logic.js', 'photo.js', 'cut.js', 'supabase.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/seed/')) return;
  const save = r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(x => x.put(e.request, c))); } return r; };
  const copy = () => caches.match(e.request, { ignoreSearch: true });
  // Chrome refuse de mettre en cache une réponse de plus de 10 Mo environ lue au fil de l'eau : on la lit en entier d'abord.
  const saveBig = r => { if (r.ok) { const c = r.clone(); e.waitUntil(c.arrayBuffer().then(async b => (await caches.open(C)).put(e.request, new Response(b, { headers: { 'content-type': c.headers.get('content-type') ?? 'application/octet-stream' } })))); } return r; };
  if (u.pathname.includes('/m/')) return e.respondWith(copy().then(h => h || fetch(e.request).then(saveBig)));
  const net = fetch(e.request).then(save), late = new Promise(r => setTimeout(r, SLOW)).then(copy);
  e.waitUntil(net.catch(() => {}));
  e.respondWith(Promise.race([net, late.then(h => h || net)]).catch(() => copy().then(h => h || Response.error())));
});
