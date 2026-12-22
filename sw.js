// LUMA TUNE service worker. All paths are RELATIVE so the app works from a GitHub Pages sub-path (https://user.github.io/repo/).
const V = 'luma-v4.7.0';
const SHELL = ['./', 'index.html', 'config.js', 'css/styles.css', 'js/app.js', 'js/core.js', 'js/db.js', 'js/engine.js', 'js/cloud.js', 'js/admin.js', 'js/i18n.js', 'js/pitch-worklet.js', 'js/features.js', 'js/icons.js', 'js/i18n-fil.js', 'js/online.js', 'js/hub.js', 'js/lyrics.js', 'version.json',
  'manifest.webmanifest', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/logo-transparent.png', 'assets/favicon.png', 'assets/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('luma-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return; // Supabase/CDN/LRCLIB go straight to the network
  if (r.headers.get('range')) return; // media range requests are never cached
  // network-first (fresh deploys win), cache fallback when offline; navigation falls back to the app shell
  e.respondWith((async () => {
    try { const res = await fetch(r); if (res.ok && res.type === 'basic') { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; }
    catch { return (await caches.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' ? await caches.match('index.html') : Response.error()); }
  })());
});
