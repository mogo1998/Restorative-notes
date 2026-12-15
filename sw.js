// Offline copy and update path. A new version is installed in the background and only
// switches over when you tap "Update now", so nothing changes in the middle of a note.
const VERSION = "1.0.0";
const CACHE = "rn-app-" + VERSION;
const FILES = ["./", "CHANGELOG.txt", "app.css", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "index.html", "js/app.js", "js/audio.js", "js/engine.js", "js/store.js", "js/sync.js", "js/templates.js", "js/version.js", "js/zip.js", "manifest.webmanifest", "vendor/LICENSE-msal.txt", "vendor/msal-browser.min.js"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("rn-app-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", e => {
  if (!e.data) return;
  if (e.data.type === "skipWaiting") self.skipWaiting();
  if (e.data.type === "version" && e.ports && e.ports[0]) e.ports[0].postMessage({ type: "version", version: VERSION });
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return; // Microsoft sign-in and OneDrive are never cached
  if (u.pathname.endsWith("/redirect.html")) return;                       // sign-in hand-back page: always live
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    if (e.request.mode === "navigate") { const idx = await c.match("index.html"); if (idx) return idx; }
    return fetch(e.request);
  })());
});
