const CACHE_NAME = "goodscores-shell-v121";
const APP_ROOT = new URL("./", self.registration.scope).href;
const APP_SHELL = [
  "./",
  "./privacy.html",
  "./manifest.webmanifest",
  "./assets/css/app.css",
  "./assets/css/choices.min.css",
  "./assets/js/api.js",
  "./assets/js/buttonLoading.js",
  "./assets/js/dom.js",
  "./assets/js/generationProgress.js",
  "./assets/js/navigation.js",
  "./assets/js/savedItems.js",
  "./assets/js/studentMenu.js",
  "./assets/js/appNotifications.js",
  "./assets/js/main.js",
  "./assets/js/pages/landing.js",
  "./assets/js/pages/auth.js",
  "./assets/js/pages/emailAuth.js",
  "./assets/js/pages/onboarding.js",
  "./assets/js/pages/dashboard.js",
  "./assets/js/pages/account.js",
  "./assets/js/pages/profileDetails.js",
  "./assets/js/pages/payment.js",
  "./assets/js/pages/agent.js",
  "./assets/js/questionCache.js",
  "./assets/js/pages/mockPreparation.js",
  "./assets/js/pages/mock.js",
  "./assets/js/pages/demoPreparation.js",
  "./assets/js/pages/guestDemo.js",
  "./assets/js/pages/practice.js",
  "./assets/js/pages/practiceCbt.js",
  "./assets/js/pages/saved.js",
  "./assets/js/vendor/pptx.js",
  "./assets/js/vendor/choices.js",
  "./assets/js/vendor/dompurify.js",
  "./assets/js/pages/examRunner.js",
  "./assets/js/pwa.js",
  "./assets/icons/app.svg",
  "./assets/icons/favicon-16.png",
  "./assets/icons/favicon-32.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/app-192.png",
  "./assets/icons/app-512.png",
  "./assets/images/landing-study.jpg",
  "./assets/icons/lucide.svg"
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
      Promise.all(keys.filter((key) => key.startsWith("goodscores-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    console.error("Could not read push notification.", error);
  }
  event.waitUntil(self.registration.showNotification(
    typeof data.title === "string" ? data.title : "GoodScores",
    {
      body: typeof data.message === "string" ? data.message : "You have a new notification.",
      icon: new URL("./assets/icons/app-192.png", self.registration.scope).href,
      timestamp: Date.parse(data.sentAt) || Date.now()
    }
  ));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const root = new URL(APP_ROOT);
    const existing = windows.find((client) => {
      const url = new URL(client.url);
      return url.origin === root.origin && (url.pathname === root.pathname || url.pathname === `${root.pathname}index.html`);
    });
    if (existing) return existing.focus();
    return self.clients.openWindow(APP_ROOT);
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin || /(?:^|\/)api\//.test(url.pathname)) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(request)) || (await caches.match(APP_ROOT)) || Response.error())
    );
    return;
  }

  if (url.pathname === new URL("config.js", self.registration.scope).pathname) {
    event.respondWith(fetch(request, { cache: "no-cache" }));
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request))
  );
});
