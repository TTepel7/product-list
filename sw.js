'use strict';

const VERSION = 'shopping-list-v6';
const PREFIX = 'shopping-list:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const assets = [
  './', './index.html', './css/styles.css', './js/app.js', './js/catalog.js',
  './js/storage.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png',
  './icons/maskable-512.png', './icons/products.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    assets.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' }))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') {
      return (await cache.match(new URL('./index.html', self.registration.scope))) || fetch(event.request);
    }
    return (await cache.match(event.request)) || fetch(event.request);
  })());
});
