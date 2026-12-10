/*
 * QEEP service worker (DESIGN_SYSTEM.md section 14, AC-35).
 *
 * It only caches the static shell: hashed build assets, fonts, icons, the manifest, and the offline
 * page. It never caches /api/*, RPC responses, cross-origin requests, or anything that could hold
 * signing data or key material. Navigations always go to the network first; when the network is
 * unavailable the visitor gets the offline page, never a stale copy of a vault page.
 */
const SHELL = 'qeep-shell-v1';
const PRECACHE = ['/offline', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isShellAsset(url) {
  return url.pathname.startsWith('/_next/static/') || /^\/(icon|apple-icon)[\w-]*\.png$/.test(url.pathname) || url.pathname === '/manifest.webmanifest';
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // RPC, explorers, anything cross-origin: untouched
  if (url.pathname.startsWith('/api/')) return;             // vault data is never cached

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/offline').then((r) => r || Response.error())));
    return;
  }
  if (isShellAsset(url)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
        return res;
      }))
    );
  }
});
