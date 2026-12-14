<script setup lang="ts">
// "Break down by": a chart's answers split by the groups of another question (or AI themes), with a test
// of the difference (analysis.ts crosstab()). Questions and theme charts work the same way, using the
// chart's respondents: every filter except the chart's own.
import { computed } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import { crosstab, labelOf } from "../analysis.js";
import { short } from "../labels.js";
import { useInsights } from "../context.js";
import Verdict from "./Verdict.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const ctx = useInsights();

const model = computed(() => {
  props.dash.tick.value;
  const e = props.entry, bv = ctx.vars.value.find((v) => v.id === ctx.breakdown.value);
  if (!bv) return null;
  const own = e.varId ? ctx.vars.value.find((v) => v.id === e.varId) : undefined;
  const rows = props.dash.rowsExcept(e), x = crosstab(e, rows, bv, own);
  if (!x) return null;
  const total = props.dash.size, ownFilter = props.dash.selected(e).length > 0, what = e.kind === "themes" ? "chart" : "question";
  const who = rows.length < total || ownFilter
    ? `${rows.length < total ? `${rows.length} of ${total} respondents match your filters` : `All ${total} respondents`}${ownFilter ? `. This ${what}'s own filter isn't applied here, so every answer still shows` : ""}.`
    : "";
  const note = e.kind === "themes" ? "Only people who wrote an answer are counted. The test leaves out those in no theme." : "";
  return { ...x, bv, who, note };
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
      <p v-if="model.note" class="hint">{{ model.note }}</p>
      <Verdict :t="model.verdict" :multi="model.multi" />
    </template>
  </div>
</template>
