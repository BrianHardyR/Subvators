// Keeps the form app usable without signal by caching its files. Forms and unsent interviews are kept
// by the app itself, in its TanStack Query cache saved on the phone (see app.js).
const CACHE = "sv-forms-v8";
// Forms saved by earlier versions of this helper. Never deleted: the app reads a form from here if the
// phone has no other copy (see olderCopy in app.js).
const FORMS = "sv-saved-forms";
const SHELL = ["/s", "/s/app.css", "/s/app.js", "/vendor/tanstack-query-core.min.js", "/s/manifest.webmanifest", "/fonts/fonts.css", "/images/logo.PNG", "/favicon.ico"];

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
