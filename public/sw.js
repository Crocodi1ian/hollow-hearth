const CACHE_PREFIX = 'hollow-hearth-v4';
const CACHE_NAME = `${CACHE_PREFIX}-shell`;
const ASSET_CACHE_NAME = `${CACHE_PREFIX}-assets`;

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './art/icon-192.png',
  './art/icon-512.png',
  './art/apple-touch-icon.png',
];

const ACTIVE_CACHES = new Set([CACHE_NAME, ASSET_CACHE_NAME]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !ACTIVE_CACHES.has(k)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function isHashedViteAsset(url) {
  return url.pathname.includes('/assets/') && /[-.][A-Za-z0-9_-]{6,}\.(js|css|woff2|wasm)$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations so returning players receive new revisions immediately
  // and precache hashed Vite bundles referenced by the freshly fetched index.html.
  if (event.request.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(event.request)
        .then(async (response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const shellCopy = response.clone();
            const textCopy = response.clone();
            const shellCache = await caches.open(CACHE_NAME);
            await shellCache.put(event.request, shellCopy);

            // Warm hashed Vite /assets/* entries discovered in HTML so offline relaunch succeeds
            textCopy
              .text()
              .then(async (html) => {
                const assetMatches = html.match(/(?:\.\/|\/)assets\/[A-Za-z0-9._-]+/g);
                if (!assetMatches || assetMatches.length === 0) return;
                const assetCache = await caches.open(ASSET_CACHE_NAME);
                await Promise.all(
                  Array.from(new Set(assetMatches)).map(async (rel) => {
                    const reqUrl = new URL(rel, self.location.href).href;
                    const existing = await assetCache.match(reqUrl);
                    if (!existing) {
                      try {
                        const res = await fetch(reqUrl);
                        if (res.ok && res.type === 'basic') {
                          await assetCache.put(reqUrl, res);
                        }
                      } catch {
                        // Ignore speculative precache errors while offline
                      }
                    }
                  }),
                );
              })
              .catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.match(event.request).then((c) => c || cache.match('./index.html'))),
        ),
    );
    return;
  }

  // Immutable cache-first for Vite content-hashed /assets/* bundles
  if (isHashedViteAsset(url)) {
    event.respondWith(
      caches.open(ASSET_CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request)
            .then((response) => {
              if (response && response.status === 200 && response.type === 'basic') {
                cache.put(event.request, response.clone());
              }
              return response;
            })
            .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
        }),
      ),
    );
    return;
  }

  // Stale-while-revalidate for static icons, models, and manifest
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const networkFetch = fetch(event.request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(event.request, response.clone());
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 503, statusText: 'Offline' }));
        return cached || networkFetch;
      }),
    ),
  );
});
