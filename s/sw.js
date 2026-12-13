// Keeps the form usable without signal: the app files are cached, and so is each form once opened.
const CACHE = "sv-forms-v6";
// Saved forms live in their own cache, which updates never delete: a phone that has opened a form
// can keep using it offline after the website is updated. Only the app files are replaced.
const FORMS = "sv-saved-forms";
const SHELL = ["/s", "/s/app.css", "/s/app.js", "/s/manifest.webmanifest", "/fonts/fonts.css", "/images/logo.PNG", "/favicon.ico"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then(async (keys) => {
    const saved = await caches.open(FORMS);
    for (const k of keys.filter((k) => k !== CACHE && k !== FORMS)) {
      // Copy forms saved by an older version before its cache goes.
      const old = await caches.open(k);
      for (const req of await old.keys()) {
        if (new URL(req.url).pathname === "/api/public/form" && !(await saved.match(req))) await saved.put(req, await old.match(req));
      }
      await caches.delete(k);
    }
  }).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // Form definitions: try the network for the newest version, fall back to the saved copy.
  if (url.pathname === "/api/public/form") {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(FORMS).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "content-type": "application/json" } }))));
    return;
  }
  // Any form page is the same app shell.
  if (url.origin === location.origin && /^\/s\/[^/.]+\/?$/.test(url.pathname)) {
    e.respondWith(fetch(e.request).catch(() => caches.match("/s")));
    return;
  }
  // App files and fonts (all served from this site): saved copy first, then the network (and save it for next time).
  if (url.origin === location.origin && (SHELL.includes(url.pathname) || url.pathname.startsWith("/fonts/"))) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
  }
});
