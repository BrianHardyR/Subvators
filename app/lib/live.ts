// Live updates: while a page is on screen and someone is signed in, ask /api/changes every 8 seconds
// and refresh only the reads whose area changed (database triggers count every change; see migration 12).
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
    case "responses": return [keys.home, keys.forms, keys.form(form), keys.links(form), keys.formEnumerators(form), keys.insights(form)];
    case "forms": return [keys.home, keys.forms, ["form"], keys.insights()];
    case "enumerators": return [keys.home, keys.roster, ["form-enumerators"], keys.insights()];
    case "links": return [keys.links(form), keys.home, keys.insights(form)];
    case "themes": return [keys.insights(form)];
    case "team": return [keys.team];
    case "settings": return [keys.privacy, keys.home];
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
