import "./legacy-hash.js"; // first: rewrites old /studio#form/<id> addresses before the router reads the address
import { createApp } from "vue";
import { VueQueryPlugin } from "@tanstack/vue-query";
import "../styles/base.css";
import "./studio.css";
import App from "./App.vue";
import { router } from "./router.js";
import { currentUser } from "./session.js";
import { queryClient } from "../lib/query.js";
import { stopTour } from "../lib/tour.js";

router.beforeEach(async (to) => {
  if (to.meta.open) return true;
  // Only a "not signed in" answer (401) means signing in; when the check can't be made (offline, server
  // trouble) the page opens and shows its own error with Try again, rather than a sign-in screen.
  const me = await currentUser().catch(() => undefined);
  if (me === undefined) return true;
  if (!me) return { name: "sign-in", query: to.fullPath === "/" ? {} : { next: to.fullPath } };
  if (me.mustReset) return { name: "new-password" };
  // A page whose scope they lack still opens at its address: App.vue shows "You don't have access to this"
  // in its place, so a bookmark works again as soon as an admin gives them the scope.
  return true;
});

// After a release, a tab opened earlier asks for page files that no longer exist (their names change with
// every build), and the navigation fails silently. Load the page afresh instead, once per address.
router.onError((err: unknown, to) => {
  const text = err instanceof Error ? err.message : String(err);
  if (!/dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(text)) return;
  const href = router.resolve(to).href;
  try { if (sessionStorage.getItem("sv-reloaded") === href) return; sessionStorage.setItem("sv-reloaded", href); } catch { /* reload anyway */ }
  location.assign(href);
});
router.afterEach(() => { try { sessionStorage.removeItem("sv-reloaded"); } catch { /* nothing kept */ } });
// A tour belongs to the page it points at: going to another page (the back button, say) ends it.
router.afterEach((to, from) => { if (to.path !== from.path) stopTour(); });

createApp(App).use(router).use(VueQueryPlugin, { queryClient }).mount("#app");
