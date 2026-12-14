<script setup lang="ts">
// A form's dashboard (/insights/:form and its sections). Loads the answers once and keeps their filters
// while moving between Progress, The collection, Questions, Analysis and Download. Live updates bring
// new answers in without losing the filters; switching Live/Test or the version starts afresh.
import { computed, markRaw, onMounted, onUnmounted, provide, ref, shallowRef, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import type { InsightsData } from "@shared/api/insights.js";
import type { AiThemesReply } from "@shared/api/ai.js";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import { Dashboard, type Snapshot } from "@/studio/insights/engine.js";
import { buildVars } from "@/studio/insights/analysis.js";
import { INSIGHTS } from "@/studio/insights/context.js";
import { MODE_WORDS, short } from "@/studio/insights/labels.js";
import { PALETTES, paletteId } from "@/studio/insights/palettes.js";
import * as S from "@/studio/insights/stats.js";
import TermLayer from "@/studio/insights/parts/TermLayer.vue";
import "@/studio/insights/insights.css";

const route = useRoute();
const router = useRouter();
const client = useQueryClient();
const form = computed(() => String(route.params.form ?? ""));
const version = computed(() => (typeof route.query.version === "string" ? route.query.version : ""));
const test = computed(() => route.query.test === "1");
const path = computed(() => `/api/insights/data?form=${encodeURIComponent(form.value)}${version.value ? `&version=${encodeURIComponent(version.value)}` : ""}${test.value ? "&test=1" : ""}`);
const data = useApi<InsightsData>(() => keys.insights(form.value, version.value, test.value ? "test" : "live"), path);

const dash = shallowRef<Dashboard | null>(null);
const themes = shallowRef<Record<string, AiThemesReply>>({});
const breakdown = ref("");
let scope = "";
// The filters to carry over. A load with no answers (all test answers removed, say) has no charts to hold
// filters, so the ones from before it are kept until answers come back.
let kept: Snapshot | null = null;
watch(() => data.data.value, (D) => {
  if (!D) return;
  S.configure(D.analysis);
  const next = markRaw(new Dashboard(D));
  const now = `${D.form.id}|${D.allVersions ? "all" : D.version}|${D.test}`;
  // New answers for the same view keep the filters; another version or Live/Test starts afresh.
  if (now === scope) {
    kept = dash.value?.size ? dash.value.snapshot() : kept;
    if (kept) next.restore(kept);
  } else { breakdown.value = ""; kept = null; }
  scope = now;
  themes.value = D.themes;
  dash.value = next;
}, { immediate: true });
const vars = computed(() => (dash.value ? buildVars(dash.value) : []));
provide(INSIGHTS, { dash, vars, breakdown, themes, reload: () => client.invalidateQueries({ queryKey: keys.insights(form.value) }) });

const D = computed(() => dash.value?.D ?? null);
const title = computed(() => (D.value ? dash.value?.label(D.value.definition.title) || D.value.form.title : "Insights"));
const isHome = computed(() => route.name === "insights-form");
usePage(() => ({
  title: title.value,
  back: isHome.value ? { to: { name: "insights" }, label: "Insights" } : { to: { name: "insights-form", params: { form: form.value }, query: route.query }, label: short(title.value, 22) },
}));
const reloading = computed(() => Boolean(dash.value && data.isFetching.value && !data.data.value));

function setParam(k: "version" | "test", v: string | null): void {
  const query = { ...route.query };
  if (v === null || v === "") delete query[k]; else query[k] = v;
  void router.replace({ query });
}
const versionValue = computed(() => (D.value ? (D.value.allVersions ? "all" : String(D.value.version)) : ""));
const SECTIONS = [
  { name: "insights-form", label: "Progress" },
  { name: "insights-collection", label: "The collection" },
  { name: "insights-questions", label: "Questions" },
  { name: "insights-analysis", label: "Analysis" },
  { name: "insights-download", label: "Download" },
] as const;

// Charts need the full width on tablets and laptops.
onMounted(() => document.body.classList.add("wide"));
onUnmounted(() => document.body.classList.remove("wide"));
</script>

<template>
  <QueryState :loading="!dash && data.isPending.value" :error="dash ? null : data.error.value" label="Loading the dashboard…" :rows="5" @retry="data.refetch()">
    <div v-if="dash && D" class="ins" :class="{ reloading }" :aria-busy="reloading">
      <PageIntro :title="title" :lead="`${MODE_WORDS[D.form.mode] ?? ''} · /s/${D.form.id}${D.form.status === 'published' ? '' : ' · not published yet'}`" guide="dashboard" />
      <!-- One row of controls: Live/Test, version, colours. Option text stays short so all three fit a phone. -->
      <div class="controls">
        <div class="dataseg" role="group" aria-label="Which answers">
          <button type="button" :aria-pressed="!D.test" @click="D.test && setParam('test', null)">Live</button>
          <button type="button" :aria-pressed="D.test" @click="!D.test && setParam('test', '1')">Test</button>
        </div>
        <select :value="versionValue" aria-label="Form version" title="Form version" @change="setParam('version', ($event.target as HTMLSelectElement).value)">
          <option value="all" title="All versions together">All versions</option>
          <option v-for="v in [...D.versions].reverse()" :key="v.version" :value="String(v.version)" :title="`Version ${v.version}${v.status === 'published' ? '' : ' (draft)'}, ${v.responses} interviews`">
            V{{ v.version }}{{ v.status === "published" ? "" : " draft" }} · {{ v.responses }}
          </option>
        </select>
        <select v-model="paletteId" aria-label="Chart colours" title="Chart colours">
          <option v-for="(p, id) in PALETTES" :key="id" :value="id">Colours: {{ p.name }}</option>
        </select>
      </div>
      <p v-if="D.test" class="note">Showing test answers from team members trying the form. They are never mixed with real results.</p>
      <p v-if="D.allVersions" class="note">Answers from all versions are shown together, question by question, using version {{ D.version }}'s wording. If a question's wording or answers changed between versions, look at versions separately.</p>
      <nav class="segtabs instabs" aria-label="Dashboard sections">
        <RouterLink v-for="s in SECTIONS" :key="s.name" :to="{ name: s.name, params: { form }, query: route.query }" :aria-current="route.name === s.name ? 'page' : undefined">{{ s.label }}</RouterLink>
      </nav>
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="isHome ? 'progress' : dash.chartGroup" />
      </RouterView>
      <TermLayer />
    </div>
  </QueryState>
</template>
