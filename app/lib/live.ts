// Live updates: while a page is on screen and someone is signed in, ask /api/changes every 8 seconds
// and refresh only the reads whose area changed (database triggers count every change; see migrations 12 and 13).
import { onScopeDispose, watch } from "vue";
import type { QueryClient } from "@tanstack/vue-query";
import type { Changes } from "../../shared/api/changes.js";
import { getJson } from "./api.js";
import { keys } from "./query.js";

const EVERY = 8_000;

/** The reads to refresh when an area of the change feed moves. `form` is the form id in "responses:<id>". */
export function keysForArea(area: string): (readonly unknown[])[] {
  const [kind, form = ""] = area.split(":");
  switch (kind) {
    // A new answer: that form's counts everywhere, people's answer counts, and what a backup or retention would hold.
    case "responses": return [keys.home, keys.forms, keys.links(form), keys.formEnumerators(form), keys.insights(form), keys.roster, keys.backup, keys.privacy];
    // A form made, edited, published or stopped. No dashboard is refetched for it: an open dashboard keeps
    // its answers, and picks up a new title or version the next time it is opened. (Opens count under "links".)
    case "forms": return [keys.home, keys.forms, keys.roster];
    case "enumerators": return [keys.home, keys.roster, ["form-enumerators"], keys.insights()];
    case "links": return [keys.links(form), keys.home, keys.insights(form)];
    case "themes": return [keys.insights(form)];
    // Members, and what each can do: the signed-in person's own scopes are read again with them.
    case "team": return [keys.team, keys.me];
    // Organisation settings (app_settings): the privacy notice and the website's settings (the contact form's
    // kinds of enquiry are shown in the enquiries lists).
    case "settings": return [keys.privacy, keys.website, keys.home, keys.enquiries];
    // A new enquiry from the website, or a teammate working on one: the inbox, the open enquiry, the dashboard,
    // Home's card and what a backup would hold.
    case "enquiries": return [keys.enquiries, keys.home, keys.backup];
    default: return [];
  }
}

/** Starts polling for the lifetime of the calling scope. `active` says whether to poll (signed in). */
export function useLiveUpdates(client: QueryClient, active: () => boolean): void {
  let last: Record<string, number> | null = null;
  let busy = false;
  const tick = async (): Promise<void> => {
    if (busy || document.visibilityState !== "visible" || !active()) return;
    busy = true;
    try {
      const { changes } = await getJson<Changes>("/api/changes");
      if (last) {
        const moved = Object.keys(changes).filter((k) => changes[k] !== last?.[k]);
        await Promise.all(moved.flatMap(keysForArea).map((queryKey) => client.invalidateQueries({ queryKey })));
      }
      last = changes;
    } catch { /* offline or signed out: try again next time */ } finally { busy = false; }
  };
  const timer = setInterval(() => { void tick(); }, EVERY);
  const onShow = (): void => { if (document.visibilityState === "visible") void tick(); };
  document.addEventListener("visibilitychange", onShow);
  // Take the first counts as soon as someone is signed in, so changes from then on are caught.
  watch(active, (on) => { if (on) void tick(); }, { immediate: true });
  onScopeDispose(() => { clearInterval(timer); document.removeEventListener("visibilitychange", onShow); });
}
