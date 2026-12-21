<script lang="ts">
// The model being edited lives outside the component, so leaving the tab (or a live update that
// remounts the section) doesn't lose it. It is reset when another form is opened.
import { reactive } from "vue";
import type { SavedModel } from "@shared/api/insights.js";
type Draft = { name: string; outcome: { id: string; kind: "binary" | "number"; yes: string[] }; predictors: SavedModel["predictors"] };
const state = reactive<{ form: string; index: number; draft: Draft | null }>({ form: "", index: -1, draft: null });
</script>

<script setup lang="ts">
// Models: what goes with an outcome? Logistic or linear regression fitted in the browser on the
// respondents matching the filters. Models can be saved for the team; the AI can explain a result.
import { computed, nextTick, onMounted, ref, shallowRef } from "vue";
import { useRoute } from "vue-router";
import type { ModelsReply } from "@shared/api/insights.js";
import type { AiExplainReply } from "@shared/api/ai.js";
import { postJson } from "@/lib/api.js";
import { alertDialog, confirmDialog } from "@/lib/dialog.js";
import { plural } from "@/lib/format.js";
import BusyButton from "@/studio/editor/BusyButton.vue";
import * as S from "../stats.js";
import { bareP, labelOf, runModel, unusable, type ModelResult } from "../analysis.js";
import { short } from "../labels.js";
import { useInsights, useDash } from "../context.js";
import Term from "./Term.vue";

const ctx = useInsights();
const dash = useDash();
const models = computed<SavedModel[]>(() => dash.D.models ?? []);
const blank = (): Draft => ({ name: "", outcome: { id: "", kind: "binary", yes: [] }, predictors: [] });
if (state.form !== dash.D.form.id) Object.assign(state, { form: dash.D.form.id, index: -1, draft: null });
const draft = computed<Draft>(() => (state.draft ??= blank()));
const byId = computed(() => new Map(ctx.vars.value.map((v) => [v.id, v])));
const outcomeVar = computed(() => byId.value.get(draft.value.outcome.id));
const problem = ref("");
const rowError = ref<{ i: number; text: string } | null>(null);
const saving = ref(false);
const result = shallowRef<{ name: string; r: ModelResult; filters: string } | null>(null);
const resultError = ref("");
const explaining = ref(false);
const explained = shallowRef<AiExplainReply | null>(null);
const explainError = ref("");

const toSaved = (d: Draft): SavedModel => ({
  name: d.name.trim(),
  outcome: d.outcome.kind === "number" ? { id: d.outcome.id, kind: "number" } : { id: d.outcome.id, kind: "binary", yes: [...d.outcome.yes] },
  predictors: d.predictors.map((p) => ({ ...p })),
});
const toDraft = (m: SavedModel): Draft => ({ name: m.name, outcome: { id: m.outcome.id, kind: m.outcome.kind, yes: m.outcome.kind === "binary" ? [...m.outcome.yes] : [] }, predictors: m.predictors.map((p) => ({ ...p })) });
const labelFor = (id: string): string => byId.value.get(id)?.label ?? id;

function pickOutcome(id: string): void {
  const v = byId.value.get(id);
  const d = draft.value;
  d.outcome = { id, kind: v?.kind === "number" ? "number" : "binary", yes: [] };
  d.predictors = d.predictors.filter((p) => p.id !== id);
}
function toggleYes(k: string): void {
  const yes = draft.value.outcome.yes, i = yes.indexOf(k);
  if (i >= 0) yes.splice(i, 1); else yes.push(k);
}
const isPred = (id: string): boolean => draft.value.predictors.some((p) => p.id === id);
function togglePred(id: string, kind: "category" | "number", on: boolean): void {
  const d = draft.value;
  d.predictors = on ? [...d.predictors.filter((p) => p.id !== id), { id, kind }] : d.predictors.filter((p) => p.id !== id);
}

function filterText(): string {
  const parts: string[] = [];
  if (dash.area) parts.push("Map area");
  for (const e of dash.filteredEntries()) parts.push(`${short(e.title, 40)}: ${dash.selected(e).map((k) => e.labels[k] ?? String(k)).join(", ")}`);
  return parts.join("; ") || "none";
}
function run(m: SavedModel): string | null {
  const why = unusable(m, ctx.vars.value, dash);
  if (why) return why;
  try {
    result.value = { name: m.name, r: runModel(m, ctx.vars.value, dash.filtered().map((d) => d.r)), filters: filterText() };
    explained.value = null; explainError.value = ""; resultError.value = "";
    return null;
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}
function runDraft(): void { problem.value = run(toSaved(draft.value)) ?? ""; }
function runSaved(i: number): void {
  const m = models.value[i];
  if (!m) return;
  const why = unusable(m, ctx.vars.value, dash);
  if (why) { rowError.value = { i, text: why }; return; }
  rowError.value = null;
  Object.assign(state, { index: i, draft: toDraft(m) });
  const err = run(m);
  result.value = err ? null : result.value;
  resultError.value = err ?? "";
}
// A link from search names a saved model (?model=<name>): it is run and shown straight away.
const route = useRoute();
onMounted(async () => {
  const i = typeof route.query.model === "string" ? models.value.findIndex((m) => m.name === route.query.model) : -1;
  if (i < 0) return;
  runSaved(i);
  await nextTick();
  document.getElementById("model-result")?.scrollIntoView({ block: "start" });
});
function edit(i: number): void { const m = models.value[i]; if (m) Object.assign(state, { index: i, draft: toDraft(m) }); }
function fresh(): void { Object.assign(state, { index: -1, draft: null }); result.value = null; }

async function saveList(list: SavedModel[]): Promise<boolean> {
  try {
    await postJson<ModelsReply>("/api/insights/models", { form: dash.D.form.id, models: list });
    Object.assign(state, { index: -1, draft: null });
    await ctx.reload();
    return true;
  } catch (e) { problem.value = e instanceof Error ? e.message : String(e); return false; }
}
async function save(): Promise<void> {
  problem.value = "";
  if (!draft.value.name.trim()) { problem.value = "Give the model a name first."; document.getElementById("m-name")?.focus(); return; }
  const list = [...models.value];
  if (state.index >= 0) list[state.index] = toSaved(draft.value); else list.push(toSaved(draft.value));
  saving.value = true;
  await saveList(list);
  saving.value = false;
}
async function remove(i: number): Promise<void> {
  const m = models.value[i];
  if (!m) return;
  const yes = await confirmDialog({ title: "Delete the saved model?", body: `“${m.name}” is removed for everyone on the team.`, ok: "Delete model", danger: true });
  if (!yes) return;
  const list = models.value.filter((_, k) => k !== i);
  if (!(await saveList(list))) await alertDialog({ body: problem.value });
}

async function explain(): Promise<void> {
  const x = result.value;
  if (!x || explaining.value) return;
  explaining.value = true; explainError.value = "";
  const { r } = x;
  const model = { kind: r.fit.kind, outcome: r.outcomeText, respondents: r.design.n, leftOut: r.design.dropped, fit: r.fitText, filters: x.filters, warnings: r.warnings, rows: r.rows };
  try { explained.value = await postJson<AiExplainReply>("/api/ai/explain", { model }); }
  catch (e) { explainError.value = e instanceof Error ? e.message : String(e); }
  finally { explaining.value = false; }
}
const logit = computed(() => result.value?.r.fit.kind === "logistic");
const fmt = (x: number): string => (logit.value ? x.toFixed(2) : `${x >= 0 ? "+" : ""}${x.toFixed(2)}`);
</script>

<template>
  <section class="analysis" aria-labelledby="h-models">
    <h2 id="h-models">Models: what goes with an outcome?</h2>
    <p class="lead">Pick an outcome, such as listening weekly, and the questions to look at together. The model shows how each one is linked with the outcome when the others are taken into account. Models use the respondents matching your filters.</p>

    <template v-if="models.length">
      <h3>Saved for this form</h3>
      <div class="saved">
        <div v-for="(m, i) in models" :key="`${i}-${m.name}`" class="savedmodel">
          <strong>{{ m.name }}</strong>
          <span class="hint">{{ short(labelFor(m.outcome.id), 60) }} · {{ plural(m.predictors.length, "question", "questions") }}</span>
          <div class="row">
            <button type="button" class="button small" @click="runSaved(i)">Run</button>
            <button type="button" class="link" @click="edit(i)">Edit</button>
            <button type="button" class="link danger" @click="remove(i)">Delete</button>
          </div>
          <p v-if="rowError?.i === i" class="error" role="alert">{{ rowError.text }}</p>
        </div>
      </div>
    </template>

    <section class="panel builder">
      <h3>{{ state.index >= 0 ? `Edit “${draft.name}”` : "New model" }}</h3>
      <label class="field"><span>What to predict (the outcome)</span>
        <select id="m-outcome" :value="draft.outcome.id" @change="pickOutcome(($event.target as HTMLSelectElement).value)">
          <option value="">Choose a question</option>
          <option v-for="v in ctx.vars.value.filter((x) => !x.id.startsWith('_'))" :key="v.id" :value="v.id">{{ short(v.label, 70) }}</option>
        </select>
      </label>
      <div v-if="outcomeVar?.kind === 'category'" class="chips">
        <p class="hint">Which answers count as the outcome happening?</p>
        <button v-for="k in outcomeVar.order ?? []" :key="k" type="button" class="chip" role="checkbox" :aria-checked="draft.outcome.yes.includes(k)" @click="toggleYes(k)">{{ labelOf(outcomeVar, k) }}</button>
      </div>
      <p v-else-if="outcomeVar" class="hint">A number or score: the model shows how much higher or lower it is on average (linear regression).</p>
      <p class="label">Questions to look at together</p>
      <div class="predlist">
        <label v-for="v in ctx.vars.value.filter((x) => x.id !== draft.outcome.id)" :key="v.id" class="check">
          <input type="checkbox" :checked="isPred(v.id)" @change="togglePred(v.id, v.kind, ($event.target as HTMLInputElement).checked)" />
          <span>{{ short(v.label, 80) }}{{ v.kind === "number" ? " (number)" : "" }}</span>
        </label>
      </div>
      <label class="field"><span>Name, to save it for this form</span>
        <input id="m-name" v-model="draft.name" type="text" placeholder="e.g. Who listens weekly" />
      </label>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>
      <div class="row">
        <button type="button" class="button" @click="runDraft">Run the model</button>
        <BusyButton class="button outline" :busy="saving" :label="state.index >= 0 ? 'Save changes' : 'Save to this form'" busy-label="Saving…" @click="save" />
        <button v-if="state.index >= 0" type="button" class="link" @click="fresh">Start a new model</button>
      </div>
    </section>

    <div id="model-result">
      <p v-if="resultError" class="error">{{ resultError }}</p>
      <template v-if="result">
        <h3>{{ result.name ? `${result.name}: ` : "" }}results</h3>
        <p class="lead">Outcome: {{ result.r.outcomeText }}. {{ result.r.design.n }} respondents answered everything in the model<template v-if="result.r.design.dropped">; {{ result.r.design.dropped }} were left out because an answer was missing</template>. {{ result.r.fitText }}.</p>
        <p class="hint">{{ logit
          ? "An odds ratio above 1 means more likely, below 1 less likely, compared with the reference category in brackets, holding the other predictors constant. If the 95% confidence interval includes 1, the effect is not significant."
          : "Each coefficient is how much higher or lower the outcome is on average, compared with the reference category in brackets, holding the other predictors constant. If the 95% confidence interval includes 0, the effect is not significant." }}</p>
        <div class="scroll">
          <table class="plaintable modeltable">
            <thead><tr>
              <th>Question</th><th>Answer</th>
              <th><Term :label="logit ? 'Odds ratio' : 'Coefficient'" /> (<Term label="95% CI" term="95% confidence interval" />)</th>
              <th><Term label="p" /></th>
            </tr></thead>
            <tbody>
              <tr v-for="(row, i) in result.r.rows" :key="i" :class="{ sig: row.p < S.alpha() }">
                <td>{{ short(row.question, 60) }}</td>
                <td>{{ row.answer != null ? `${row.answer} (vs ${row.reference})` : "each 1 higher" }}</td>
                <td :title="logit ? 'Odds ratio (95% confidence interval)' : 'Coefficient (95% confidence interval)'">{{ fmt(row.estimate) }} ({{ fmt(row.low) }} to {{ fmt(row.high) }})</td>
                <td>{{ bareP(row.p) }} {{ S.stars(row.p) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-for="w in result.r.warnings" :key="w" class="note">{{ w }}</p>
        <div class="row"><BusyButton class="button outline" :busy="explaining" label="Explain these results in plain words (AI)" busy-label="Asking the AI… about 20 seconds" @click="explain" /></div>
        <p class="hint">Only this results table is sent to the AI, never anyone's answers.</p>
        <p v-if="explainError" class="error">{{ explainError }}</p>
        <div v-if="explained" class="explain">
          <h3>In plain words</h3>
          <p>{{ explained.summary }}</p>
          <ul><li v-for="p in explained.points" :key="p">{{ p }}</li></ul>
          <template v-if="explained.cautions.length"><p class="label">Cautions</p><ul class="cautions"><li v-for="p in explained.cautions" :key="p">{{ p }}</li></ul></template>
          <p class="hint">Written by AI from the table above. Check it against the numbers before sharing.</p>
        </div>
      </template>
    </div>
  </section>
</template>
