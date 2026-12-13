// What the app bar shows for the page on screen: its title, the way back, and its one main action.
// Each page calls usePage(); the bar shows the brand instead when there is no way back (tab pages).
import { onUnmounted, ref, toValue, watchEffect, type MaybeRefOrGetter } from "vue";
import type { RouteLocationRaw } from "vue-router";

export type PageAction = { label: string; to?: RouteLocationRaw; run?: () => void; busy?: boolean };
export type PageHead = { title: string; back?: { to: RouteLocationRaw; label: string }; action?: PageAction | null };

export const pageHead = ref<PageHead | null>(null);

export function usePage(head: MaybeRefOrGetter<PageHead>): void {
  const stop = watchEffect(() => {
    const h = toValue(head);
    pageHead.value = h;
    document.title = `${h.title} - Studio`;
  });
  onUnmounted(() => { stop(); pageHead.value = null; });
}
