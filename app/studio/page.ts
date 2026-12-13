// What the app bar shows for the page on screen: its title, the way back, and its one main action.
// Each page calls usePage(); the bar shows the brand instead when there is no way back (tab pages).
import { onUnmounted, shallowRef, toValue, watchEffect, type MaybeRefOrGetter } from "vue";
import type { RouteLocationRaw } from "vue-router";

export type PageAction = { label: string; to?: RouteLocationRaw; run?: () => void; busy?: boolean };
export type PageHead = { title: string; back?: { to: RouteLocationRaw; label: string }; action?: PageAction | null };

export const pageHead = shallowRef<PageHead | null>(null);

export function usePage(head: MaybeRefOrGetter<PageHead>): void {
  let mine: PageHead | null = null;
  const stop = watchEffect(() => {
    mine = toValue(head);
    pageHead.value = mine;
    document.title = `${mine.title} - Studio`;
  });
  // The next page sets its own head before this one goes, so only clear the bar if it is still ours.
  onUnmounted(() => { stop(); if (pageHead.value === mine) pageHead.value = null; });
}
