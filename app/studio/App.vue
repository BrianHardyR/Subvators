<script setup lang="ts">
// The signed-in app: app bar (brand or the way back, the page's main action, your account), the page,
// the tab bar, and the search sheet. Sign-in pages show on their own. Tabs follow the person's scopes (no
// Forms tab without "forms", no Insights tab without "results"), and a page whose scope they lack shows
// "You don't have access to this" in its place.
import { computed, ref, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import Icon from "./components/Icon.vue";
import NoAccess from "./components/NoAccess.vue";
import SearchSheet from "./components/SearchSheet.vue";
import { pageHead } from "./page.js";
import { useCan, useMe } from "./session.js";
import { useLiveUpdates } from "../lib/live.js";
import type { Tab } from "./router.js";
import type { Scope } from "@shared/scopes.js";

const route = useRoute();
const router = useRouter();
const me = useMe();
const can = useCan();
const signedInPage = computed(() => !route.meta.open);
useLiveUpdates(useQueryClient(), () => signedInPage.value && Boolean(me.data.value));

const initials = computed(() => (me.data.value?.name || me.data.value?.email || "").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join(""));
const TABS: { tab: Tab; to: string; label: string; icon: "home" | "forms" | "chart" | "team"; scope?: Scope }[] = [
  { tab: "home", to: "/", label: "Home", icon: "home" },
  { tab: "forms", to: "/forms", label: "Forms", icon: "forms", scope: "forms" },
  { tab: "insights", to: "/insights", label: "Insights", icon: "chart", scope: "results" },
  { tab: "team", to: "/team", label: "Team", icon: "team" },
];
const tabs = computed(() => TABS.filter((t) => !t.scope || can(t.scope)));
// The scope the page on screen needs and the person lacks, if any (only once we know who they are).
const missing = computed<Scope | null>(() => (me.data.value && route.meta.scope && !can(route.meta.scope) ? route.meta.scope : null));

// Search opens from the tab bar, from "/" on the keyboard, and from /studio?search (Insights links there).
const searching = ref(false);
watch(() => route.query.search, (q) => { if (q !== undefined) { searching.value = true; void router.replace({ query: { ...route.query, search: undefined } }); } }, { immediate: true });
function onKey(e: KeyboardEvent): void {
  const t = e.target;
  if (e.key === "/" && !e.ctrlKey && !e.metaKey && !(t instanceof HTMLElement && /input|textarea|select/i.test(t.tagName)) && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    searching.value = true;
  }
}
document.addEventListener("keydown", onKey);

function runAction(): void {
  const a = pageHead.value?.action;
  if (!a) return;
  if (a.to) void router.push(a.to);
  else a.run?.();
}
</script>

<template>
  <main class="wrap">
    <section v-if="signedInPage" class="app">
      <header class="apphead">
        <RouterLink v-if="pageHead?.back" class="appback" :to="pageHead.back.to">
          <span class="circ"><Icon name="back" /></span><span class="backlabel">{{ pageHead.back.label }}</span>
        </RouterLink>
        <a v-else class="appbrand" href="/" aria-label="Subvators Hub website"><img src="/img/logo-96.png" alt="" width="36" height="36"><span>Studio</span></a>
        <span class="headacts">
          <button v-if="pageHead?.action" class="button small" type="button" :disabled="pageHead.action.busy" @click="runAction">{{ pageHead.action.label }}</button>
          <RouterLink class="avatar" :to="{ name: 'you' }" :aria-label="`Your account${me.data.value ? ': ' + me.data.value.name : ''}`">{{ initials }}</RouterLink>
        </span>
      </header>
      <RouterView v-slot="{ Component }">
        <div class="pane"><NoAccess v-if="missing" :key="missing" :scope="missing" /><component :is="Component" v-else /></div>
      </RouterView>
      <nav class="tabbar" aria-label="Main">
        <RouterLink v-for="t in tabs" :key="t.tab" :to="t.to" :aria-current="route.meta.tab === t.tab ? 'page' : undefined">
          <span class="pill"><Icon :name="t.icon" /></span>{{ t.label }}
        </RouterLink>
        <button type="button" aria-haspopup="dialog" aria-keyshortcuts="/" @click="searching = true">
          <span class="pill"><Icon name="search" /></span>Search
        </button>
      </nav>
      <SearchSheet v-if="searching" @close="searching = false" />
    </section>
    <RouterView v-else />
  </main>
</template>
