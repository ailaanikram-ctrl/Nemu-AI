'use strict';
/* Service worker Nemu.
   Strategi: rangkaian dahulu, cache sebagai sandaran.
   Sebab: aplikasi ini dihos di GitHub Pages dan dikemas kini kerap.
   Cache-first menyebabkan pengguna terperangkap dengan versi lama,
   dan campuran index.html baru + app.js lama akan merosakkan aplikasi. */

const CACHE = 'nemu-v7';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './interpreter.js',
  './store.js',
  './i18n.js',
  './icons.js',
  './crop.js',
  './autobackup.js',
  './supabase.js',
  './brevo.js',
  './manifest.webmanifest',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => {
        if (hit) return hit;
        if (request.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'Luar talian' });
      }))
  );
});
