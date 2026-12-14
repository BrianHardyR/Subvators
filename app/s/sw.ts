// The phone form's service worker (served at /s/sw.js, scope /s/): keeps the form's files on the phone so it
// opens without signal. Forms and unsent interviews are kept by the app itself (see outbox.ts).
// app/build.ts bundles this file and fills in SHELL (the page and its hashed files) and CACHE (named after them).
/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;
declare const SHELL: string[];
declare const CACHE: string;

// Forms saved by the first versions of this worker. Never deleted: the app reads a form from here if the phone
// has no other copy (see olderCopy in phone.ts).
const FORMS = "sv-saved-forms";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const saved = await caches.open(FORMS);
    for (const k of (await caches.keys()).filter((k) => k !== CACHE && k !== FORMS)) {
      // Copy forms saved by an older worker before its cache goes.
      const old = await caches.open(k);
      for (const req of await old.keys()) {
        if (new URL(req.url).pathname !== "/api/public/form" || (await saved.match(req))) continue;
        const res = await old.match(req);
        if (res) await saved.put(req, res);
      }
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

const keep = (req: Request, res: Response): Response => {
  if (res.ok) { const copy = res.clone(); void caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
};

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Every form address is the same page: the newest from the network, the saved copy without signal
  // (or after 3 seconds of a weak one).
  if (/^\/s(\/[^/.]+)?\/?$/.test(url.pathname)) {
    const net = fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); void caches.open(CACHE).then((c) => c.put("/s", copy)); }
      return res;
    });
    const slow = new Promise<void>((ok) => setTimeout(ok, 3000)).then(() => caches.match("/s"));
    e.respondWith(Promise.race([net.catch(() => caches.match("/s")), slow.then((hit) => hit ?? net)]).then((r) => r ?? net));
    return;
  }
  // Hashed app files never change, and fonts and images rarely: the saved copy first.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/") || SHELL.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => keep(e.request, res))));
  }
});

export {};
