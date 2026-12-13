// Keeps the form app usable without signal by caching its files. Forms and unsent interviews are kept
// by the app itself, in its TanStack Query cache saved on the phone (see app.js).
const CACHE = "sv-forms-v12";
// Forms saved by earlier versions of this helper. Never deleted: the app reads a form from here if the
// phone has no other copy (see olderCopy in app.js).
const FORMS = "sv-saved-forms";
const SHELL = ["/s", "/s/app.css", "/s/app.js", "/s/privacy-notice.js", "/s/share.js", "/vendor/qrcode-generator.js", "/vendor/tanstack-query-core.min.js", "/s/manifest.webmanifest", "/fonts/fonts.css", "/images/logo.PNG", "/favicon.ico"];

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
  // App code (app.js, app.css, the data library): the network first, so a phone with signal always runs the
  // newest app with the newest forms; the saved copy when offline or after 3 seconds of a weak signal.
  // Fonts and images rarely change: saved copy first.
  if (url.origin === location.origin && (SHELL.includes(url.pathname) || url.pathname.startsWith("/fonts/"))) {
    const save = (res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; };
    if (/\.(js|css)$/.test(url.pathname) && !url.pathname.startsWith("/fonts/")) {
      const net = fetch(e.request).then(save);
      const slow = new Promise((ok) => setTimeout(ok, 3000)).then(() => caches.match(e.request));
      e.respondWith(Promise.race([net.catch(() => caches.match(e.request)), slow.then((hit) => hit || net)]).then((r) => r || net));
      return;
    }
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(save)));
  }
});
