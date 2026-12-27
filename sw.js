// Garde l'app dans l'appareil pour l'ouvrir sans internet.
// À chaque changement de l'app, augmenter VERSION : les appareils proposent alors « Mettre à jour ».
const VERSION = 'v4';
const PREFIX = 'mes-projets-', CACHE = PREFIX + VERSION, FONTS = PREFIX + 'polices';
const FILES = ['./', 'donnees.js', 'synchro.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap';
const isFont = u => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);

// Les polices sont un plus : si elles ne se chargent pas, l'app marche quand même.
async function fonts() {
  const c = await caches.open(FONTS), r = await fetch(FONT_CSS);
  if (!r.ok) return;
  const css = await r.clone().text();
  await c.put(FONT_CSS, r);
  const latin = css.split('/*').filter(b => /^ latin \*/.test(b)).join('');
  await Promise.all([...new Set((latin || css).match(/https:\/\/fonts\.gstatic\.com[^)'"]+/g))].slice(0, 12)
    .map(async u => await c.match(u) || c.add(u)));
}
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
  e.waitUntil(fonts().catch(() => {}));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'maj') self.skipWaiting() });
self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET') return;
  if (isFont(q.url)) {
    e.respondWith(caches.open(FONTS).then(async c => await c.match(q.url) || fetch(q)));
    return;
  }
  if (!q.url.startsWith(self.registration.scope)) return;
  const key = q.mode === 'navigate' ? self.registration.scope : q.url;
  e.respondWith(caches.open(CACHE).then(async c => await c.match(key) || fetch(q)));
});
