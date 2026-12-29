// Network first, cached copy when offline. The household data is never kept here, so it cannot
// be shown after sign-out. Only same-origin GETs are kept, and never a no-store or
// redirected response: behind Cloudflare Access an expired session redirects to a login page
// that must not be cached as the app.
const CACHE = "sparky-v2";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/seed/")) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        const noStore = response.headers.get("cache-control")?.includes("no-store");
        if (response.ok && response.type === "basic" && !response.redirected && !noStore) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        if (request.mode === "navigate") {
          const shell = await cache.match("/");
          if (shell) return shell;
        }
        return Response.error();
      }),
  );
});
