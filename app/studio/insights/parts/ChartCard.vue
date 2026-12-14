<script setup lang="ts">
// One chart card. Every card has the same order, so controls never sit among the figures:
//   header - the question, what kind it is, the base (information only)
//   tools  - the view switch and "Clear this filter" (controls only)
//   body   - the chart, pie, table or other view
//   side   - breakdown table, "Other" answers, what AI themes mean (beside the chart on wide screens)
// Views: one-answer questions with 2-8 answers: Bars, Pie, Stacked, Table; several-answer questions:
// Bars, Table; 0-10 ratings: Bars, Groups, Table; other ratings and numbers: Bars, Summary, Table;
// interviews per day: Bars, Running total, Table. AI themes are charts like a one-answer question.
// The card holds no filter state: every view shows the Dashboard's filters and changes them the same way
// (tap an answer to pick it or unpick it; picked answers are highlighted and the rest dimmed).
import { computed, onMounted, onUnmounted, ref } from "vue";
import Icon, { type IconName } from "@/studio/components/Icon.vue";
import type { Dashboard, Entry, View } from "../engine.js";
import type { Key } from "../labels.js";
import { palette } from "../palettes.js";
import { ramp } from "../scale.js";
import BarsView from "../views/BarsView.vue";
import ColumnsView from "../views/ColumnsView.vue";
import PieView from "../views/PieView.vue";
import StackView from "../views/StackView.vue";
import GroupsView from "../views/GroupsView.vue";
import SummaryView from "../views/SummaryView.vue";
import TotalView from "../views/TotalView.vue";
import TableView from "../views/TableView.vue";
import Crosstab from "./Crosstab.vue";
import OthersList from "./OthersList.vue";
import ThemeNotes from "./ThemeNotes.vue";
import { NOT_THEMED } from "../themes.js";
import { themesAnchor } from "../theme-run.js";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const VIEWS: Record<View, { name: string; icon: IconName }> = {
  bars: { name: "Bars", icon: "v-bars" }, pie: { name: "Pie", icon: "v-pie" }, stack: { name: "Stacked", icon: "v-stack" },
  groups: { name: "Groups", icon: "v-groups" }, summary: { name: "Summary", icon: "v-summary" }, total: { name: "Running total", icon: "v-total" }, table: { name: "Table", icon: "v-table" },
};

// ---------- the chosen view, remembered per question on this device ----------
const viewKey = `sv-view-${props.dash.D.form.id}-${props.entry.id}`;
function savedView(): View {
  try { const v = localStorage.getItem(viewKey) as View | null; return v && props.entry.views.includes(v) ? v : "bars"; } catch { return "bars"; }
}
const view = ref<View>(savedView());
function pick(v: View): void {
  view.value = v;
  try { localStorage.setItem(viewKey, v); } catch { /* private window */ }
}

// ---------- figures and filters, read from the Dashboard on every change ----------
const counts = computed(() => (props.dash.tick.value, props.dash.counts(props.entry)));
const picked = computed<readonly Key[]>(() => (props.dash.tick.value, [...props.dash.selected(props.entry)]));
const answered = computed(() => (props.dash.tick.value, props.entry.numberOf ? props.dash.answeredRows(props.entry).map(props.entry.numberOf) : []));
const base = computed(() => counts.value.base);
const extra = computed(() => (props.dash.tick.value, props.entry.extra ? props.entry.extra(props.dash.answeredRows(props.entry)) : ""));
const baseText = computed(() => `Base: ${base.value} respondent${base.value === 1 ? "" : "s"}${extra.value ? ` · ${extra.value}` : ""}`);
const label = (k: Key): string => props.entry.labels[k] ?? String(k);
const toggle = (k: Key): void => props.dash.toggle(props.entry, k);
const setKeys = (keys: Key[]): void => props.dash.setFilters(props.entry, keys);
// Pie and Stacked show the answers in the question's own order (their colours follow it).
const whole = computed(() => {
  const m = new Map(counts.value.groups.map((g) => [g.key, g.value]));
  return (props.entry.whole?.order ?? []).map((k) => ({ key: k, value: m.get(k) ?? 0 }));
});

// Colours follow the answer, never its rank. Ordered answers (scales, age) get one hue, light to dark.
const colours = computed(() => {
  const P = palette(), order = props.entry.whole?.order ?? [];
  const list = props.entry.whole?.ordinal ? ramp(P.ramp[0], P.ramp[1], Math.max(2, order.length)) : order.map((_, i) => P.cat[i % P.cat.length] ?? P.main);
  return new Map(order.map((k, i) => [k, list[i] ?? P.main]));
});
// People in no theme are a neutral grey, not a category colour.
const colourOf = (k: Key): string => (k === NOT_THEMED ? "#9aa39c" : colours.value.get(k) ?? "#9aa39c");
// The card's scroll target: its question, or its grouping for a theme chart.
const anchor = props.entry.themes ? themesAnchor(props.entry.themes.key) : props.entry.q ? `q-${props.entry.q.id}` : undefined;

// ---------- the card's width, for labels and drawings ----------
const body = ref<HTMLElement | null>(null);
const width = ref(320);
let ro: ResizeObserver | null = null;
onMounted(() => {
  width.value = body.value?.clientWidth || 320;
  let t: ReturnType<typeof setTimeout> | undefined;
  ro = new ResizeObserver(() => {
    const w = body.value?.clientWidth ?? 0;
    if (!w || w === width.value) return;
    clearTimeout(t);
    t = setTimeout(() => { width.value = w; }, 100);
  });
  if (body.value) ro.observe(body.value);
});
onUnmounted(() => ro?.disconnect());
</script>

<template>
  <article class="card" :class="[entry.tile, { qsec: entry.section === 'questions' }]" :id="anchor" :data-q="entry.kind === 'themes' ? undefined : entry.q?.id" :data-entry="entry.id">
    <header class="cardhead">
      <h3>{{ entry.title }}</h3>
      <p v-if="entry.sub" class="sub">{{ entry.sub }}</p>
      <p class="base">{{ entry.chart === "none" ? "No answers yet." : baseText }}</p>
      <p v-if="entry.mixedNote" class="note mixedscale">{{ entry.mixedNote }}</p>
    </header>
    <div class="cardtools" role="group" aria-label="Chart controls">
      <div v-if="entry.views.length > 1" class="viewseg" role="group" aria-label="Show as">
        <button v-for="v in entry.views" :key="v" type="button" :aria-pressed="view === v" :title="VIEWS[v].name" :aria-label="VIEWS[v].name" @click="pick(v)">
          <Icon :name="VIEWS[v].icon" /><span>{{ VIEWS[v].name }}</span>
        </button>
      </div>
      <slot name="tools" />
      <button v-if="picked.length" type="button" class="button outline small reset" @click="dash.clear(entry)">Clear this filter</button>
    </div>
    <div ref="body" class="cardbody">
      <template v-if="entry.chart !== 'none'">
        <template v-if="view === 'bars'">
          <BarsView v-if="entry.chart === 'row'" :groups="counts.groups" :base="base" :picked="picked" :label="label" :width="width" @pick="toggle" />
          <ColumnsView v-else :groups="counts.groups" :base="base" :picked="picked" :label="label" :width="width" :days="Boolean(entry.days)" @pick="toggle" />
        </template>
        <PieView v-else-if="view === 'pie'" :groups="whole" :base="base" :picked="picked" :label="label" :colour="colourOf" :width="width" @pick="toggle" />
        <StackView v-else-if="view === 'stack'" :groups="whole" :base="base" :picked="picked" :label="label" :colour="colourOf" @pick="toggle" />
        <GroupsView v-else-if="view === 'groups'" :values="answered" :picked="picked" @set="setKeys" />
        <SummaryView v-else-if="view === 'summary'" :values="answered" :width="width" />
        <TotalView v-else-if="view === 'total'" :groups="counts.groups" :label="label" :width="width" />
        <TableView v-else :groups="counts.groups" :base="base" :picked="picked" :label="label" @pick="toggle" />
      </template>
    </div>
    <div class="cardside">
      <Crosstab v-if="entry.section === 'questions'" :dash="dash" :entry="entry" />
      <slot name="side" />
      <OthersList v-if="entry.others" :dash="dash" :entry="entry" />
      <ThemeNotes v-if="entry.themes" :dash="dash" :group="entry.themes" />
    </div>
  </article>
</template>
