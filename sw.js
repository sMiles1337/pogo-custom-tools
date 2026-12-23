// PoGo Toolkit Service Worker — Network-First for App Assets with Robust Offline Fallback
const CACHE_NAME = 'pogo-toolkit-v7';
const NETWORK_TIMEOUT_MS = 4000;

const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/tokens.css',
  './css/shell.css',
  './css/shadow-level.css',
  './css/catch-calc.css',
  './css/gift-planner.css',
  './js/app.js',
  './js/registry.js',
  './js/storage.js',
  './js/ui.js',
  './tools/shadow-level/levelData.js',
  './tools/shadow-level/index.js',
  './tools/catch-calc/catchMath.js',
  './tools/catch-calc/catchState.js',
  './tools/catch-calc/index.js',
  './tools/gift-planner/giftLogic.js',
  './tools/gift-planner/giftState.js',
  './tools/gift-planner/index.js',
];

function isSameOrigin(requestUrl) {
  return requestUrl.origin === self.location.origin;
}

function isStaticMedia(requestUrl) {
  return /\.(png|jpg|jpeg|webp|svg|ico|woff2?|ttf)$/i.test(requestUrl.pathname);
}

// Install: pre-cache fresh copies bypassing browser HTTP cache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          ASSETS_TO_CACHE.map((url) =>
            fetch(new Request(url, { cache: 'reload' }))
              .then((resp) => {
                if (resp && resp.status === 200) {
                  return cache.put(url, resp);
                }
              })
              .catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

// Activate: remove older cache buckets and claim active tabs
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((name) => {
            if (name !== CACHE_NAME) {
              return caches.delete(name);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Message channel for safe cache-only refresh (never touches localStorage)
self.addEventListener('message', (event) => {
  const type = event.data?.type;
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (type === 'CLEAR_APP_CACHE') {
    event.waitUntil(
      caches
        .keys()
        .then((names) => Promise.all(names.map((n) => caches.delete(n))))
        .then(() => {
          event.ports?.[0]?.postMessage({ ok: true });
        })
        .catch((err) => {
          event.ports?.[0]?.postMessage({ ok: false, error: String(err) });
        })
    );
  }
});

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Network timeout'));
      }
    }, timeoutMs);

    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(response);
        }
      })
      .catch((err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const reqUrl = new URL(event.request.url);

  // Strategy 1: Cache-First with background revalidation for icons & external fonts
  if (!isSameOrigin(reqUrl) || isStaticMedia(reqUrl)) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const networkPromise = fetch(event.request)
          .then((resp) => {
            if (resp && resp.status === 200) {
              const clone = resp.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return resp;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    );
    return;
  }

  // Strategy 2: Network-First (with 4s lie-fi timeout & offline cache fallback) for app HTML/JS/CSS/JSON
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const networkReq = cachedResponse
        ? fetchWithTimeout(event.request, NETWORK_TIMEOUT_MS)
        : fetch(event.request, { cache: 'no-cache' });

      return networkReq
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        })
        .catch(() => {
          if (cachedResponse) return cachedResponse;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          throw new Error('Offline and not cached');
        });
    })
  );
});
