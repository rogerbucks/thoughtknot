// Hardened Service Worker: caches only static read-only UI assets (never '/', never /api/, never Tier 1 data).
const CACHE = 'thoughtknot-studio-assets-v4';
const STATIC_ASSETS = ['/styles.css', '/passkey-client.js', '/app.js', '/lib/router.mjs', '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(STATIC_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept or cache HTML shells, auth endpoints, SSE, or any API/vault data.
  if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname.startsWith('/api/')) return;
  if (!STATIC_ASSETS.includes(url.pathname)) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
