const CACHE_NAME = "ecobinsmart-v7-motion-and-account";
const SHELL_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./firebase.js",
  "./supabase-auth.js",
  "./supabase-piket.js",
  "./three-bg.js",
  "../assets/vendor/supabase-js.umd.2.57.4.js",
  "../assets/vendor/qrcode-generator-2.0.4.js",
  "../assets/vendor/qr-scanner-1.4.2.umd.min.js",
  "../assets/vendor/qr-scanner-1.4.2-worker.min.js",
  "../assets/vendor/ecobinsmart-motion.js",
  "./manifest.webmanifest"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))
  ));
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() =>
    caches.match(event.request).then(cached => cached || (
      event.request.mode === "navigate"
        ? caches.match("./index.html", { ignoreSearch: true })
        : new Response("Offline: file tidak tersedia di cache.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        })
    ))
  ));
});
