// __VERSION__ is filled in by the build, so every release gets its own complete cache.
const CACHE = "fdm-__VERSION__";
const FILES = [
  "./",
  "./styles.css",
  "./js/app.js",
  "./js/calc.js",
  "./js/vault.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  const fresh = FILES.map((file) => new Request(file, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      const old = names.filter((name) => name.startsWith("fdm-") && name !== CACHE);
      await Promise.all(old.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // version.json always comes from the network, so a deployment can be checked
  if (url.pathname.endsWith("/version.json")) return;
  const wanted = event.request.mode === "navigate" ? "./" : event.request;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(wanted))
      .then((hit) => hit || fetch(event.request)),
  );
});

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json() ?? {};
  } catch {
    message = { body: event.data.text() };
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "FD Manager Pro", {
      body: message.body || "A deposit needs your attention.",
      icon: "./icon-192.png",
      tag: message.tag,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      return open.length > 0 ? open[0].focus() : self.clients.openWindow("./");
    }),
  );
});
