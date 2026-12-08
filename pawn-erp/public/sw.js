/* Pawn ERP service worker (hand-written; registered only in production builds).
 * Caches the app shell and static files only. Never caches /api (data, sign-in) or other sites.
 * The build replaces __BUILD_ID__ (vite.config.ts), so each deploy is a new version. */
const VERSION = '__BUILD_ID__';
const SHELL = `pawn-shell-${VERSION}`;
const ASSETS = 'pawn-assets-v1';
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  // No skipWaiting here: the app shows "new version, reload" and asks us to switch.
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('pawn-shell-') && k !== SHELL).map((k) => caches.delete(k)));
      await trimAssets();
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isStatic(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:js|css|woff2?|ttf|png|svg|ico|webp|jpg)$/.test(url.pathname)
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Data, sign-in, files and the live-update stream always go to the network.
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  if (req.headers.get('authorization')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        // Pages always come fresh from the server (new deploys show at once); offline page when down.
        try {
          return await fetch(req);
        } catch {
          return (await caches.match(OFFLINE_URL)) || Response.error();
        }
      })()
    );
    return;
  }

  if (isStatic(url)) {
    // Built files have a content hash in the name: cache first.
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(ASSETS).then((c) => c.put(req, copy));
        }
        return res;
      })()
    );
  }
});

/** Keep the asset cache from growing without bound across many deploys. */
async function trimAssets(max = 300) {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}
