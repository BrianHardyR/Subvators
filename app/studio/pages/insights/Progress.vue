<script setup lang="ts">
// Progress: interviews received against the sample targets, and each enumerator's interviews.
// On phones it also lists the dashboard's other sections (wide screens show them as tabs).
import { computed } from "vue";
import { useRoute } from "vue-router";
import SectionList from "@/studio/components/SectionList.vue";
import ListRow from "@/studio/components/ListRow.vue";
import { useInsights } from "@/studio/insights/context.js";
import { answerLabels } from "@/studio/insights/labels.js";
import { plural } from "@/lib/format.js";
import EnumeratorTable from "@/studio/insights/parts/EnumeratorTable.vue";
import TargetsEditor from "@/studio/insights/parts/TargetsEditor.vue";

const ctx = useInsights();
const route = useRoute();
const dash = computed(() => ctx.dash.value);
const D = computed(() => dash.value?.D);
const counts = computed(() => {
  const d = D.value;
  if (!d) return [];
  const consented = d.responses.length;
  return [
    { n: d.counts.total, label: "interviews received" },
    { n: d.counts.complete, label: "complete" },
    { n: consented - d.counts.complete, label: "stopped early" },
    { n: d.counts.refused, label: "declined consent" },
  ];
});
const meters = computed(() => {
  const d = D.value, t = d?.targets;
  if (!d || !t) return [];
  const done = d.responses.filter((r) => r.complete);
  const out = [{ label: "All complete interviews", n: done.length, target: t.total }];
  if (t.by) {
    const q = d.definition.questions.find((x) => x.id === t.by);
    const labels = q ? answerLabels(d.definition, q) : {};
    for (const [g, target] of Object.entries(t.groups)) {
      const n = done.filter((r) => { const a = r.a[t.by ?? ""]; return Array.isArray(a) ? a.includes(g) : a === g; }).length;
      out.push({ label: labels[g] || g, n, target });
    }
  }
  return out;
});
// Progress counts every answer, so say so while filters are on (they still apply in the other sections).
const filtered = computed(() => { const d = dash.value; return d ? (d.tick.value, d.anyFilter()) : false; });
const share = (n: number, target: number): string => `${((target ? Math.min(1, n / target) : 0) * 100).toFixed(1)}%`;
const sections = computed(() => {
  const d = D.value;
  if (!d) return [];
  const n = d.responses.length, qs = d.definition.questions.filter((q) => q.type !== "consent").length;
  return [
    { name: "insights-collection", icon: "pin" as const, title: "The collection", sub: "When, where and by whom, and which links" },
    { name: "insights-questions", icon: "quote" as const, title: "Questions", sub: `${plural(qs, "question", "questions")}, each with its chart` },
    { name: "insights-analysis", icon: "spark" as const, title: "Analysis", sub: "What's related, and models" },
    { name: "insights-download", icon: "download" as const, title: "Download", sub: n ? `${plural(n, "interview", "interviews")} as a spreadsheet` : "No answers yet" },
  ];
});
</script>

<template>
  <section v-if="D" class="panel" aria-labelledby="h-progress" data-tour="ins-progress">
    <h2 id="h-progress">Fieldwork progress</h2>
    <p v-if="filtered" class="muted">Progress counts every answer. Your filters still apply in the other sections.</p>
    <div class="stats">
      <div v-for="c in counts" :key="c.label" class="stat"><strong>{{ c.n }}</strong><span>{{ c.label }}</span></div>
    </div>
    <div class="targets">
      <h3>Sample targets</h3>
      <p v-if="!D.targets" class="hint">Set how many complete interviews you need, overall and by group, to track progress here.</p>
      <div v-for="m in meters" :key="m.label" class="meter" role="group" :aria-label="`${m.label}: ${m.n} of ${m.target}`">
        <div class="meter-head"><span>{{ m.label }}</span><strong>{{ m.n }} of {{ m.target }}{{ m.n >= m.target ? " ✓" : "" }}</strong></div>
        <div class="meter-bar"><span :style="{ width: share(m.n, m.target) }" /></div>
      </div>
      <p v-if="D.targets?.calc?.population" class="hint">Worked out for a population of {{ D.targets.calc.population.toLocaleString() }}, ±{{ D.targets.calc.margin }}% margin of error at {{ D.targets.calc.confidence }}% confidence.</p>
      <details class="edit-targets">
        <summary>{{ D.targets ? "Change targets" : "Set targets" }}</summary>
        <TargetsEditor :key="JSON.stringify(D.targets)" :form-id="D.form.id" :def="D.definition" :targets="D.targets" @saved="ctx.reload()" />
      </details>
    </div>
    <template v-if="D.form.mode !== 'self' && D.enumerators.length">
      <h3>Enumerators</h3>
      <EnumeratorTable :enumerators="D.enumerators" />
    </template>
  </section>
  <section v-if="D && !D.responses.length" class="panel"><h2>No answers yet</h2><p class="lead">Charts appear here as interviews are sent.</p></section>
  <div class="inslist">
    <SectionList heading="Sections">
      <ListRow v-for="s in sections" :key="s.name" :title="s.title" :icon="s.icon" :sub="s.sub" :to="{ name: s.name, params: { form: route.params.form }, query: route.query }" />
    </SectionList>
  </div>
</template>
