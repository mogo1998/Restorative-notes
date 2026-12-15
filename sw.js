// Offline copy and update path. A new version is installed in the background and only
// switches over when you tap "Update now", so nothing changes in the middle of a note.
const VERSION = "1.3.0";
const CACHE = "rn-app-" + VERSION;
const FILES = ["./", "CHANGELOG.txt", "app.css", "fonts/OFL-LICENSE.txt", "fonts/SourceSans3-Bold.ttf", "fonts/SourceSans3-Regular.ttf", "fonts/SourceSans3-SemiBold.ttf", "fonts/SourceSerif4-SemiBold.ttf", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "index.html", "js/app.js", "js/audio.js", "js/engine.js", "js/lb-smart.js", "js/lb.js", "js/store.js", "js/sync.js", "js/templates.js", "js/version.js", "js/zip.js", "manifest.webmanifest", "vendor/LICENSE-msal.txt", "vendor/msal-browser.min.js"];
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
  if (u.pathname.endsWith("/lb/frame.html")) { e.respondWith(lbFrame()); return; } // new patient Letter Builder (from OneDrive)
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    if (e.request.mode === "navigate") { const idx = await c.match("index.html"); if (idx) return idx; }
    return fetch(e.request);
  })());
});

// The Letter Builder is never part of the public site. The copy imported from OneDrive is kept in this
// iPad's database (it holds no patient data) and served here with no network access at all.
const LB_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
function lbFrame() {
  return new Promise(res => {
    const nf = () => res(new Response("<!doctype html><meta charset=utf-8><p style='font:16px system-ui;padding:20px'>The new patient Letter Builder is not on this iPad yet. Use Get results and pick Restorative Scribe &gt; templates &gt; new-patient &gt; Restorative Letter Builder.html.</p>", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": LB_CSP, "Cache-Control": "no-store" } }));
    const r = indexedDB.open("ipad-notes");
    r.onupgradeneeded = () => { r.transaction.abort(); };   // never create the database from here
    r.onerror = nf;
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("tpl")) { db.close(); return nf(); }
      const q = db.transaction("tpl").objectStore("tpl").get("new-patient/letter-builder");
      q.onsuccess = () => { db.close(); const row = q.result; if (!row || !row.html) return nf(); res(new Response(row.html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": LB_CSP, "Cache-Control": "no-store" } })); };
      q.onerror = () => { db.close(); nf(); };
    };
  });
}
