<script setup lang="ts">
// Setting sample targets: a total (optionally worked out from the population, margin of error and
// confidence), split by the answers to one question. Saved for everyone on the team.
import { computed, ref, watch } from "vue";
import type { FormDefinition } from "@shared/form.js";
import type { SampleTargets, TargetsReply } from "@shared/api/insights.js";
import { postJson } from "@/lib/api.js";
import BusyButton from "@/studio/editor/BusyButton.vue";
import { answerLabels, answerOrder, tr } from "../labels.js";

const props = defineProps<{ formId: string; def: FormDefinition; targets: SampleTargets | null }>();
const emit = defineEmits<{ saved: [] }>();
const Z: Record<string, number> = { 90: 1.645, 95: 1.96, 99: 2.576 };
const t = props.targets ?? { total: 0, by: null, groups: {}, calc: null };
const pop = ref<number | "">(t.calc?.population ?? "");
const margin = ref<number>(t.calc?.margin ?? 5);
const conf = ref<string>(String(t.calc?.confidence ?? 95));
const total = ref<number | "">(t.total || "");
const by = ref<string>(t.by ?? "");
const worked = ref("");
const err = ref("");
const busy = ref(false);
const splitQs = computed(() => props.def.questions.filter((q) => q.type === "one" && (q.options ?? []).length));
const groups = ref<{ id: string; label: string; n: number }[]>([]);

function fillGroups(keep: boolean): void {
  const q = splitQs.value.find((x) => x.id === by.value);
  if (!q) { groups.value = []; return; }
  const labels = answerLabels(props.def, q), ids = answerOrder(q).filter((k) => k !== "other");
  // Group targets start as an equal split; the team changes them to match the sampling plan.
  groups.value = ids.map((k) => ({ id: k, label: labels[k] ?? k, n: keep && t.by === q.id && t.groups[k] != null ? (t.groups[k] ?? 0) : Math.ceil((Number(total.value) || 0) / ids.length) }));
}
fillGroups(true);
watch(by, () => fillGroups(false));

function work(): void {
  const N = Number(pop.value), e = Number(margin.value) / 100, z = Z[conf.value] ?? 1.96;
  if (!N || !e) { worked.value = "Enter the population and margin of error first."; return; }
  const n0 = (z * z * 0.25) / (e * e), n = Math.ceil(n0 / (1 + (n0 - 1) / N));
  total.value = n;
  worked.value = `n = Z² × p(1 − p) / e² = ${Math.ceil(n0)}, adjusted for a population of ${N.toLocaleString()}: ${n}. (p = 0.5)`;
  fillGroups(false);
}
async function save(): Promise<void> {
  err.value = ""; busy.value = true;
  try {
    await postJson<TargetsReply>("/api/insights/targets", {
      form: props.formId,
      targets: { total: Math.round(Number(total.value) || 0), by: by.value || null, groups: Object.fromEntries(groups.value.map((g) => [g.id, Math.round(Number(g.n) || 0)])), calc: pop.value ? { population: Number(pop.value), margin: Number(margin.value), confidence: Number(conf.value) } : null },
    });
    emit("saved");
  } catch (e) {
    err.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = false; }
}
</script>

<template>
  <div class="editor-box">
    <p class="label">Work it out (optional)</p>
    <div class="grid3">
      <label class="field"><span>Population size</span><input v-model="pop" type="number" min="1" inputmode="numeric"></label>
      <label class="field"><span>Margin of error (%)</span><input v-model="margin" type="number" min="1" max="20" step="0.5"></label>
      <label class="field"><span>Confidence</span><select v-model="conf"><option v-for="c in [90, 95, 99]" :key="c" :value="String(c)">{{ c }}%</option></select></label>
    </div>
    <button type="button" class="link" @click="work">Work out the total from these</button>
    <p class="hint">{{ worked }}</p>
    <label class="field"><span>Total complete interviews needed</span><input v-model="total" type="number" min="1" inputmode="numeric"></label>
    <label class="field"><span>Split the target by</span>
      <select v-model="by"><option value="">No split</option><option v-for="q in splitQs" :key="q.id" :value="q.id">{{ (q.role ? "★ " : "") + tr(def, q.text).slice(0, 60) }}</option></select>
    </label>
    <p class="hint">Group targets start as an equal split; change them to match your sampling plan.</p>
    <div class="grid2">
      <label v-for="g in groups" :key="g.id" class="field"><span>{{ g.label }}</span><input v-model="g.n" type="number" min="0" inputmode="numeric"></label>
    </div>
    <p v-if="err" class="error" role="alert">{{ err }}</p>
    <BusyButton class="button" :busy="busy" label="Save targets" busy-label="Saving…" @click="save" />
  </div>
</template>
