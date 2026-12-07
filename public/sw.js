const CACHE_NAME = 'jpbus-static-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Strictly bypass non-GET requests
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Strictly bypass cross-origin requests
  if (url.origin !== self.location.origin) return;

  // Strictly bypass live API endpoints, map tiles, and SSE streams
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/tiles/')) return;
  const accept = request.headers.get('accept') || '';
  if (accept.includes('text/event-stream')) return;

  // Immutable hashed bundle assets: cache-first
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone());
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // App/landing navigation: network-first with dedicated cache keys ('/app' vs '/')
  if (request.mode === 'navigate') {
    const cacheKey = url.pathname.startsWith('/app') ? '/app' : '/';
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(cacheKey)
            .then((r) => r || caches.match('/app'))
            .then((r) => r || caches.match('/'))
            .then((r) => r || Response.error())
        )
    );
  }
});
