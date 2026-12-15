/* KaiFlix service worker (phase 3C PWA).
   Strategy:
   - Page navigations: network-first, cached home page as offline fallback.
   - /api/* : network only, never cached.
   - /admin and admin.html: never intercepted, never cached.
   - Same-origin static assets (icons, manifest, favicon):
     stale-while-revalidate.
   - Cross-origin and non-GET requests: not intercepted.
   Bump CACHE_VERSION when the caching behaviour changes; old caches are
   deleted on activate. */
const CACHE_VERSION = "kaiflix-v2-20261215";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;
const PRECACHE = ["/", "/manifest.webmanifest", "/favicon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((cache) =>
        cache.add(new Request("/", { cache: "no-store" }))
      )
      .then(() => caches.open(STATIC_CACHE))
      .then((cache) =>
        Promise.all(
          PRECACHE.slice(1).map((path) =>
            cache.add(new Request(path, { cache: "no-store" }))
          )
        )
      )
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== PAGE_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never touch the API or the admin panel.
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/admin" || url.pathname === "/admin.html") return;
  if (request.headers.has("X-Admin-Password")) return;

  // Page navigations: fresh HTML when online, cached home page offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request.url, { cache: "no-store", credentials: "same-origin" })
        .then((response) => {
          if (response.ok && (url.pathname === "/" || url.pathname === "/index.html")) {
            const copy = response.clone();
            caches.open(PAGE_CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match("/", { cacheName: PAGE_CACHE })
            .then(
              (cached) =>
                cached ||
                new Response("You are offline. Reconnect and try again.", {
                  status: 503,
                  headers: { "Content-Type": "text/plain; charset=utf-8" },
                })
            )
        )
    );
    return;
  }

  // Manifest: always fresh so install metadata updates with deploys.
  if (url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      fetch(request.url, { cache: "no-store", credentials: "same-origin" }).catch(
        () => caches.match(request, { cacheName: STATIC_CACHE })
      )
    );
    return;
  }

  // Same-origin static assets: serve from cache, refresh in background.
  if (/\.(?:png|jpg|jpeg|webp|svg|ico|txt)$/.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
});
