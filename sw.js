/* Keeps the app's own files on the device so it opens fast and starts offline.
   Your data is not cached here: it always comes from your Supabase project. */
const V = 'pc-v41';
const SHELL = ['./', 'index.html', 'db.js', 'auth.js', 'hr.js', 'tq.js', 'setup-hr.sql', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/brand-96.png', 'icons/logo-wide.png', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin;
  const font = u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';
  if (!own && !font) return; // Supabase calls go straight to the network
  // Network first, so updates arrive; the saved copy is used when offline.
  // App files are always re-checked with the server (no 10-minute browser cache), so updates arrive at once.
  e.respondWith(fetch(own ? new Request(e.request, { cache: 'no-cache' }) : e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)) }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (own && e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
