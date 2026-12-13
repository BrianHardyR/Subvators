// What the search sheet and Home share: recent searches (kept on this device) and a search to open with.
// The sheet itself is opened by App.vue when the address carries ?search.
import { ref } from "vue";
import type { Router } from "vue-router";

const RECENT_KEY = "sv-recent-searches";

/** Searches made on this device, newest first (the same list the old Studio kept). */
export const recentSearches = ref<string[]>(readRecent());

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

export function rememberSearch(text: string): void {
  const q = text.trim();
  if (q.length < 2) return;
  const list = [q, ...recentSearches.value.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  recentSearches.value = list;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* private mode */ }
}

/** The text the sheet starts with the next time it opens (taken once). */
export const startWith = ref("");

/** Opens the search sheet, optionally with a search already typed. */
export function openSearch(router: Router, text = ""): void {
  startWith.value = text;
  void router.replace({ query: { ...router.currentRoute.value.query, search: "" } });
}
