<script setup lang="ts">
// "What's related": every pair of questions tested on the respondents matching the filters, corrected
// for multiple comparisons; only clear links are shown, as a matrix and as one card each.
import { nextTick, onMounted, onUnmounted, shallowRef, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import * as S from "../stats.js";
import { bareP, finding, kindOf, kindText, position, effectValue, related, type Pair, type Var } from "../analysis.js";
import { TEST_TERM, EFFECT_TERM, num } from "../glossary.js";
import { short } from "../labels.js";
import { useInsights, useDash } from "../context.js";
import Term from "./Term.vue";

const ctx = useInsights();
const dash = useDash();
const router = useRouter();
const route = useRoute();
type Result = { n: number; tests: Pair[]; found: Pair[]; matrix: Var[] };
const res = shallowRef<Result | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

function compute(): void {
  const recs = dash.filtered().map((d) => d.r);
  const { tests, found, cands } = related(ctx.vars.value, recs);
  const matrix = cands.filter((v) => tests.some((t) => t.a === v || t.b === v));
  res.value = { n: recs.length, tests, found, matrix: matrix.length >= 3 ? matrix : [] };
}
compute();
watch(() => dash.tick.value, () => { clearTimeout(timer); timer = setTimeout(compute, 200); });
onUnmounted(() => clearTimeout(timer));

const cardId = (t: Pair): string => `rel-${t.a.id}-${t.b.id}`;
const shortQ = (v: Var): string => v.num ?? v.label;
const clear = (t: Pair | undefined): t is Pair => Boolean(t && (t.q ?? 1) < S.alpha() && S.effectLabel(t) !== "negligible");
function find(a: Var, b: Var): Pair | undefined {
  return res.value?.tests.find((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a));
}
function cellTitle(row: Var, col: Var, t: Pair | undefined): string {
  if (!clear(t)) return `${shortQ(row)} × ${shortQ(col)}: ${t ? "not significant" : "not tested"}`;
  const k = kindOf(t);
  return `${shortQ(row)} × ${shortQ(col)}: ${k === "pos" ? "positive correlation" : k === "neg" ? "negative correlation" : "association"}, effect size ${S.effectLabel(t)}, q ${bareP(t.q ?? 1)}`;
}
function goCard(t: Pair): void {
  const c = document.getElementById(cardId(t));
  if (!c) return;
  c.scrollIntoView({ block: "start", behavior: "smooth" });
  c.classList.add("flash");
  setTimeout(() => c.classList.remove("flash"), 1200);
}
// A link from search names a finding's card (#rel-<a>-<b>): it is scrolled to and flashed.
onMounted(async () => {
  if (!route.hash.startsWith("#rel-")) return;
  await nextTick();
  const id = decodeURIComponent(route.hash.slice(1)), t = res.value?.found.find((x) => cardId(x) === id);
  if (t) goCard(t);
});
function crosstabFor(t: Pair): { cat: Var; other: Var } | null {
  const cat = [t.a, t.b].find((v) => v.kind === "category" && (v.order ?? []).length <= 12);
  const other = cat === t.a ? t.b : t.a;
  return cat && other.anchor ? { cat, other } : null;
}
async function seeCrosstab(t: Pair): Promise<void> {
  const x = crosstabFor(t);
  if (!x) return;
  ctx.breakdown.value = x.cat.id;
  await router.push({ name: "insights-questions", params: route.params, query: route.query });
  await nextTick();
  setTimeout(() => document.getElementById(x.other.anchor ?? "")?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
}
function gauge(t: Pair): { signed: boolean; at: number; from: number; width: number; zones: string[] } {
  const pos = position(t), signed = t.test === "Spearman", up = (t.rho ?? 0) > 0;
  const at = signed ? 50 + (up ? 1 : -1) * pos * 50 : pos * 100;
  const zones = ["none", "weak", "moderate", "strong"];
  return { signed, at, from: signed ? Math.min(50, at) : 0, width: signed ? Math.abs(at - 50) : at, zones: signed ? [...zones].reverse().concat(zones) : zones };
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<template>
  <section v-if="res" class="analysis" aria-labelledby="h-related">
    <h2 id="h-related">What's related</h2>
    <p class="lead">
      Every pair of questions was tested on the {{ res.n }} respondents matching your filters ({{ res.tests.length }} tests).
      P-values are adjusted for multiple comparisons with the <Term label="Benjamini–Hochberg correction" /> and shown as <Term label="q" />-values;
      only significant associations (q &lt; {{ num(S.alpha()) }}) with at least a weak <Term label="effect size" term="Effect size" /> are listed.
      Pairs need at least {{ S.settings().minN }} <Term label="respondents" term="Minimum respondents" /> answering both.
      <Term label="Correlation does not imply causation" />.
    </p>
    <p v-if="!res.found.length" class="note">No clear relationships at this sample size.</p>
    <template v-else>
      <section v-if="res.matrix.length" class="relmap">
        <h3><Term label="Association matrix" /></h3>
        <div class="scroll">
          <table class="relmatrix">
            <thead><tr><th />
              <th v-for="v in res.matrix.slice(0, -1)" :key="v.id" scope="col" :title="v.label">{{ shortQ(v) }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="(row, i) in res.matrix.slice(1)" :key="row.id">
                <th scope="row" :title="row.label">{{ shortQ(row) }}</th>
                <td v-for="(col, j) in res.matrix.slice(0, -1)" :key="col.id" :class="{ off: j > i }">
                  <template v-if="j <= i">
                    <button v-if="clear(find(row, col))" type="button" :class="['cell', kindOf(find(row, col)!)]" :style="{ '--s': Math.max(0.18, position(find(row, col)!)).toFixed(2) }"
                      :title="cellTitle(row, col, find(row, col))" :aria-label="cellTitle(row, col, find(row, col))" @click="goCard(find(row, col)!)" />
                    <span v-else class="cell none" :title="cellTitle(row, col, find(row, col))" />
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="relkey">
          <span><i class="cell pos" style="--s:1" /><Term label="Positive correlation" /></span>
          <span><i class="cell neg" style="--s:1" /><Term label="Negative correlation" /></span>
          <span><i class="cell grp" style="--s:1" /><Term label="Association" /> / group difference</span>
          <span><i class="cell grp" style="--s:.25" />Paler = smaller <Term label="effect size" term="Effect size" /></span>
          <span><i class="cell none" />Blank = not significant</span>
        </div>
        <details class="relnames"><summary>Question numbers</summary>
          <ul><li v-for="v in res.matrix.filter((x) => x.num)" :key="v.id"><strong>{{ v.num }}</strong> {{ short(v.label, 90) }}</li></ul>
        </details>
      </section>
      <ul class="related">
        <li v-for="t in res.found.slice(0, 40)" :id="cardId(t)" :key="cardId(t)" class="relcard">
          <div :class="['relkind', kindOf(t)]"><Term :label="kindText(t)" /></div>
          <p>{{ finding(t) }}</p>
          <div class="relgauge">
            <div class="ghead"><strong><Term label="Significance" /><span class="stars" :aria-label="`q ${bareP(t.q ?? 1)}`">{{ S.stars(t.q ?? 1) }}</span></strong><span class="gev">{{ cap(S.gloss(t.q ?? 1)) }}</span></div>
            <div class="ghead"><strong><Term label="Effect size" />: {{ S.effectLabel(t) }}</strong></div>
            <div :class="['gauge', { signed: gauge(t).signed }, gauge(t).signed ? kindOf(t) : '']" role="img"
              :aria-label="`Effect size ${S.effectLabel(t)}, ${kindText(t).toLowerCase()} (${t.effectName} ${effectValue(t).toFixed(2)})`">
              <div class="gtrack2">
                <span v-for="(z, k) in gauge(t).zones" :key="k" :class="['zone', `z-${z}`]" />
                <span class="gfill" :style="{ left: `${gauge(t).from}%`, width: `${gauge(t).width}%` }" />
                <span class="gmark" :style="{ left: `${gauge(t).at}%` }" />
              </div>
            </div>
            <div class="glabels">
              <template v-if="gauge(t).signed"><span>Strong negative</span><span>0</span><span>Strong positive</span></template>
              <template v-else><span>None</span><span>Weak</span><span>Moderate</span><span>Strong</span></template>
            </div>
          </div>
          <p class="relmeta">
            <Term :label="TEST_TERM[t.test] ?? t.test" /> · <Term :label="EFFECT_TERM[t.effectName] ?? t.effectName" /> = {{ effectValue(t).toFixed(2) }} ·
            <Term label="q" /> {{ bareP(t.q ?? 1) }} · {{ t.n }} respondents
          </p>
          <button v-if="crosstabFor(t)" type="button" class="link" @click="seeCrosstab(t)">See the crosstab</button>
        </li>
      </ul>
      <p v-if="res.found.length > 40" class="hint">Showing the 40 strongest of {{ res.found.length }}.</p>
    </template>
  </section>
</template>
