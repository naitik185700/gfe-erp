// Guardian Financial Experts ERP — Lightweight PWA Service Worker
// Caches ONLY static shell assets; NEVER caches API, auth, payroll, or attendance responses.

const CACHE_NAME = 'gfe-erp-shell-v1';
const STATIC_ASSETS = ['/manifest.json', '/gfe-icon.svg', '/gfe-logo.avif'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never intercept API calls, Socket.IO, or cross-origin requests
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) {
    return;
  }

  // Network-first for HTML pages; cache fallback for static assets only
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request)),
    );
  }
});
