<script setup lang="ts">
// The filters in force on every section: how many respondents match, one pill per filter, clear all,
// download what is shown, and (on Questions) "Break down by". The pills are one row that scrolls
// sideways, the latest change first: a new or changed filter slides in at the left, in view.
import { localDay } from "../dates.js";
import { computed, nextTick, ref, watch } from "vue";
import Icon from "@/studio/components/Icon.vue";
import type { Dashboard, Entry } from "../engine.js";
import { answerOrder, short, type Key } from "../labels.js";
import { toCsv } from "../csv.js";
import { saveFile } from "@/lib/save-file.js";
import { useInsights } from "../context.js";
import FilterPill from "./FilterPill.vue";

const props = defineProps<{ dash: Dashboard; breakdown?: boolean }>();
const ctx = useInsights();
const count = computed(() => (props.dash.tick.value, { n: props.dash.shown, t: props.dash.size }));

// A question's chosen answers in answer order (ratings by number).
function ordered(e: Entry, vals: Key[]): Key[] {
  const q = e.q;
  if (q?.type === "score") return [...vals].sort((a, b) => Number(a) - Number(b));
  if (q) { const o = answerOrder(q).map(String); return [...vals].sort((a, b) => o.indexOf(String(a)) - o.indexOf(String(b))); }
  return [...vals];
}
// What a pill shows: one answer; neighbouring rating numbers as a range ("0–6", "0–2, 4–6"); otherwise up to two answers and "+n".
function summary(e: Entry, vals: Key[]): string {
  const lab = (v: Key): string => e.labels[v] ?? String(v);
  if (vals.length === 1) return lab(vals[0] ?? "");
  if (e.q?.type === "score" && vals.every((v) => Number.isInteger(Number(v)))) {
    const runs: [number, number][] = [];
    for (const n of vals.map(Number)) { const r = runs.at(-1); if (r && n === r[1] + 1) r[1] = n; else runs.push([n, n]); }
    const parts = runs.map((r) => (r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`));
    return parts.length > 3 ? `${parts.slice(0, 2).join(", ")} +${parts.length - 2}` : parts.join(", ");
  }
  return vals.length <= 2 ? vals.map(lab).join(", ") : `${lab(vals[0] ?? "")}, ${lab(vals[1] ?? "")} +${vals.length - 2}`;
}
const pills = computed(() => {
  props.dash.tick.value;
  const out: { key: string; name: string; value?: string; answers: { label: string; remove: () => void }[]; clear: () => void }[] = [];
  for (const e of props.dash.recentFilters()) {
    if (e === "area") { out.push({ key: "map", name: "Map area", answers: [], clear: () => props.dash.setArea(null) }); continue; }
    const vals = ordered(e, [...props.dash.selected(e)]);
    out.push({
      key: e.id, name: short(e.title, 32), value: summary(e, vals),
      answers: vals.length > 1 ? vals.map((v) => ({ label: e.labels[v] ?? String(v), remove: () => props.dash.toggle(e, v) })) : [],
      clear: () => props.dash.clear(e),
    });
  }
  return out;
});
// Bring the row back to its start whenever a filter changes, so the change is seen as it slides in.
const row = ref<{ $el: HTMLElement } | null>(null);
const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
watch(() => { const p = pills.value[0]; return p ? `${p.key}=${p.value ?? ""}` : ""; }, async (now) => {
  if (!now) return;
  await nextTick();
  row.value?.$el.scrollTo({ left: 0, behavior: reduce ? "auto" : "smooth" });
});
const breakdownChoices = computed(() => ctx.vars.value.filter((v) => v.kind === "category" && (v.order ?? []).length >= 2 && (v.order ?? []).length <= 12));
function downloadShown(): void {
  const D = props.dash.D;
  saveFile(toCsv(props.dash.def, props.dash.filtered().map((d) => d.r), props.dash.themes), `${D.form.id}${D.test ? "-test" : ""}-${localDay(new Date())}.csv`);
}
</script>

<template>
  <div class="filterbar" role="region" aria-label="Filters">
    <span class="count" aria-live="polite" :title="count.n === count.t ? `All ${count.t} respondents` : `${count.n} of ${count.t} respondents match your filters`">
      <strong>{{ count.n }}</strong><span class="of">{{ count.n === count.t ? (count.t === 1 ? " person" : " people") : ` of ${count.t}` }}</span>
    </span>
    <label v-if="breakdown" class="bd" title="Break down every chart by another question">
      <span class="bdicon" aria-hidden="true"><Icon name="chart" /></span><span class="bdtext">Break down by</span>
      <select v-model="ctx.breakdown.value" aria-label="Break down every chart by">
        <option value="">No breakdown</option>
        <option v-for="v in breakdownChoices" :key="v.id" :value="v.id">{{ short(v.label, 50) }}</option>
      </select>
    </label>
    <button type="button" class="iconbtn" aria-label="Clear filters" title="Clear filters" :disabled="!pills.length" @click="dash.clearAll()"><Icon name="filter-x" /></button>
    <button type="button" class="iconbtn" aria-label="Download the answers shown, as a spreadsheet (CSV)" title="Download the answers shown, as a spreadsheet (CSV)" @click="downloadShown"><Icon name="download" /></button>
    <TransitionGroup ref="row" tag="div" name="pill" class="chips" :class="{ none: !pills.length }" aria-live="polite" aria-label="Filters in force">
      <FilterPill v-for="p in pills" :key="p.key" :name="p.name" :value="p.value" :answers="p.answers" @clear="p.clear()" />
    </TransitionGroup>
    <p class="hint">Tap any bar, or an answer in a chart's table, to filter every chart. Percentages are of the respondents who answered that question and match your other filters.</p>
  </div>
</template>
