// Keeps the form usable without signal: the app files are cached, and so is each form once opened.
const CACHE = "sv-forms-v1";
const SHELL = ["/s/index.html", "/s/app.css", "/s/app.js", "/s/manifest.webmanifest", "/images/logo.PNG", "/favicon.ico"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // Form definitions: try the network for the newest version, fall back to the saved copy.
  if (url.pathname === "/api/public/form") {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "content-type": "application/json" } }))));
    return;
  }
  // Any form page is the same app shell.
  if (url.origin === location.origin && /^\/s\/[^/.]+\/?$/.test(url.pathname)) {
    e.respondWith(fetch(e.request).catch(() => caches.match("/s/index.html")));
    return;
  }
  // App files and fonts: saved copy first, then the network (and save it for next time).
  if ((url.origin === location.origin && SHELL.includes(url.pathname)) || url.hostname.endsWith("gstatic.com") || url.hostname === "fonts.googleapis.com") {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
  }
});
