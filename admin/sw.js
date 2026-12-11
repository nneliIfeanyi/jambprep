const CACHE_NAME = "goodscores-admin-shell-v6";
const APP_ROOT = new URL("./", self.registration.scope).href;
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.css",
  "./admin.js",
  "./manifest.webmanifest",
  "../assets/icons/app.svg",
  "../assets/icons/app-192.png",
  "../assets/icons/app-512.png",
  "../assets/icons/apple-touch-icon.png"
].map((path) => new URL(path, self.registration.scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) =>
    cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" })))
  ));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys
        .filter((key) => key.startsWith("goodscores-admin-shell-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || /(?:^|\/)api\//.test(url.pathname)) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match(request)) || (await caches.match(APP_ROOT)) || Response.error()
    ));
    return;
  }
  if (url.pathname === new URL("../config.js", self.registration.scope).pathname) {
    event.respondWith(fetch(request, { cache: "no-cache" }));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});
