<script setup lang="ts">
// "Break down by": a question's answers split by the groups of another, with a test of the difference.
// It uses the same respondents as the question's chart: every filter except the question's own.
import { computed } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import { labelOf, levelsIn, pairTest } from "../analysis.js";
import { answerLabels, answerOrder, short } from "../labels.js";
import { useInsights } from "../context.js";
import Verdict from "./Verdict.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const ctx = useInsights();
const avg = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

const model = computed(() => {
  props.dash.tick.value;
  const bv = ctx.vars.value.find((v) => v.id === ctx.breakdown.value), q = props.entry.q;
  if (!bv || !q || bv.q === q) return null;
  const own = ctx.vars.value.find((v) => v.id === q.id);
  if (q.type === "score" && !own) return null; // range changed between versions: see the card's note
  const recs = props.dash.rowsExcept(props.entry).map((d) => d.r);
  const lv = levelsIn(bv, recs), groups = lv.keys.slice(0, 8);
  const multi = q.type === "many";
  const answered = (r: (typeof recs)[number]): boolean => { const a = r.a[q.id]; return multi ? Array.isArray(a) && a.length > 0 : a != null && a !== ""; };
  const inGroup = (r: (typeof recs)[number], g: string): boolean => bv.get(r) === g;
  const head = groups.map((g) => ({ g, label: short(labelOf(bv, g), 18), n: recs.filter((r) => inGroup(r, g) && answered(r)).length }));
  let rows: { label: string; cells: { text: string; w?: string }[] }[] = [];
  if (q.type === "score" || q.type === "number") {
    rows = (["Average", "Median"] as const).map((what) => ({
      label: what,
      cells: groups.map((g) => {
        const xs = recs.filter((r) => inGroup(r, g) && typeof r.a[q.id] === "number").map((r) => r.a[q.id] as number).sort((a, b) => a - b);
        if (!xs.length) return { text: "–" };
        // The median of an even count is the average of the two middle answers.
        const mid = xs.length % 2 ? (xs[(xs.length - 1) / 2] ?? 0) : ((xs[xs.length / 2 - 1] ?? 0) + (xs[xs.length / 2] ?? 0)) / 2;
        return { text: what === "Average" ? avg(xs).toFixed(1) : Number.isInteger(mid) ? String(mid) : mid.toFixed(1) };
      }),
    }));
  } else {
    const labels = answerLabels(props.dash.def, q);
    rows = answerOrder(q).map((k) => ({
      label: short(labels[k] || k, 40),
      cells: groups.map((g) => {
        const base = recs.filter((r) => inGroup(r, g) && answered(r));
        const hit = base.filter((r) => { const a = r.a[q.id]; return multi ? Array.isArray(a) && a.includes(k) : a === k; }).length;
        const pc = base.length ? Math.round((hit / base.length) * 100) : 0;
        return { text: base.length ? `${pc}%` : "–", w: `${pc}%` };
      }),
    }));
  }
  const total = props.dash.size, ownFilter = props.dash.selected(props.entry).length > 0;
  const who = recs.length < total || ownFilter
    ? `${recs.length < total ? `${recs.length} of ${total} respondents match your filters` : `All ${total} respondents`}${ownFilter ? ". This question's own filter isn't applied here, so every answer still shows" : ""}.`
    : "";
  const verdict = !multi && own ? pairTest(bv, own, recs) : null;
  return { bv, lv, groups, head, rows, who, verdict, multi, more: lv.keys.length > groups.length };
});
</script>

<template>
  <div v-if="model" class="cross">
    <h3>By {{ short(model.bv.label, 50) }}</h3>
    <p v-if="model.who" class="hint crossbase">{{ model.who }}</p>
    <!-- Filtering to one group of the breakdown leaves nothing to compare; a test would be meaningless. -->
    <p v-if="model.lv.keys.length < 2" class="verdict">
      <template v-if="model.lv.keys.length">Only one group of “{{ short(model.bv.label, 40) }}” ({{ short(labelOf(model.bv, model.lv.keys[0] ?? ""), 30) }}) matches your filters, so there is nothing to compare. Clear that filter to compare groups.</template>
      <template v-else>No respondents match your filters.</template>
    </p>
    <template v-else>
      <div class="scroll">
        <table class="crosstab">
          <thead><tr><th /><th v-for="h in model.head" :key="h.g"><span>{{ h.label }}</span><small>n={{ h.n }}</small></th></tr></thead>
          <tbody>
            <tr v-for="r in model.rows" :key="r.label"><th>{{ r.label }}</th><td v-for="(c, i) in r.cells" :key="i" :style="c.w ? { '--w': c.w } : undefined">{{ c.text }}</td></tr>
          </tbody>
        </table>
      </div>
      <p v-if="model.more" class="hint">Showing the 8 largest groups.</p>
      <Verdict :t="model.verdict" :multi="model.multi" />
    </template>
  </div>
</template>
