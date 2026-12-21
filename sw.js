// Service worker: keeps the app's own files on the phone so it opens offline,
// and picks up new versions in the background.
// Change VERSION on every release, or phones keep running the old cached files.
const VERSION = 'cookbook-v11';
const FONT_CACHE = 'cookbook-fonts';
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/db.js',
  'js/photos.js',
  'js/share.js',
  'js/snapshot.js',
  'js/zip.js',
  'js/ui.js',
  'js/drive.js',
  'js/config.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  // 'reload' skips the browser's own cache, which can still hold the previous release's files.
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION && k !== FONT_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: serve from cache, refresh in the background.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match(req);
      const fresh = fetch(req).then((res) => { cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || fresh;
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Page loads: always answer with the cached app shell (the recipe data lives in IndexedDB).
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('index.html').then((hit) => hit || fetch(req)));
    return;
  }

  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
