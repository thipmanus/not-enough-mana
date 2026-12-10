const APP_CACHE_PREFIX = 'nem-assets:' + self.registration.scope + ':';
const CACHE_NAME = APP_CACHE_PREFIX + 'v7';
const SHELL = [
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/auth.js',
  './js/game.js',
  './js/pwa.js',
  './js/storage.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];
const shellUrls = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));
const indexUrl = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  const requests = [...shellUrls].map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(APP_CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const root = url.origin + url.pathname;
  const appNavigation = request.mode === 'navigate' && (root === self.registration.scope || root === indexUrl);
  if (!appNavigation && !shellUrls.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(appNavigation ? indexUrl : request.url);
    return match ?? fetch(request);
  })());
});
