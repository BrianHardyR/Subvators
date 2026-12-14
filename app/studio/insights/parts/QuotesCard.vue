<script setup lang="ts">
// Written answers from the respondents matching the filters, newest first, with the AI themes action beside them.
import { computed, ref } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import { answerLabels } from "../labels.js";
import type { ResponseRow } from "@shared/api/insights.js";
import ThemesStart from "./ThemesStart.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const shown = ref(8);
const qid = props.entry.q?.id ?? "";
const items = computed(() => (props.dash.tick.value, props.dash.filtered().filter((d) => { const a = d.r.a[qid]; return typeof a === "string" && a.trim(); })));
// Grouping is offered once anyone has written an answer, whatever the filters.
const anyWritten = props.dash.rows.some((d) => { const a = d.r.a[qid]; return typeof a === "string" && a.trim() !== ""; });
// Who said it: the respondent details (age group, gender...) the form marks with a role.
function who(r: ResponseRow): string {
  const parts: string[] = [];
  for (const q of props.dash.def.questions) {
    if (!q.role) continue;
    const a = r.a[q.id];
    if (a == null) continue;
    const labels = answerLabels(props.dash.def, q);
    parts.push(Array.isArray(a) ? a.map((x) => labels[x] || x).join(", ") : labels[String(a)] || String(a));
  }
  return parts.join(", ");
}
</script>

<template>
  <article class="card qsec" :id="`q-${qid}`" :data-q="qid">
    <header class="cardhead">
      <h3>{{ entry.title }}</h3>
      <p class="sub">{{ entry.sub }}</p>
      <p class="base">{{ items.length }} written answer{{ items.length === 1 ? "" : "s" }}</p>
    </header>
    <div class="cardbody">
      <div class="chart">
        <ul class="quotes">
          <li v-for="d in items.slice(-shown).reverse()" :key="d.r.uid"><q>{{ d.r.a[qid] }}</q><span class="who">{{ who(d.r) }}</span></li>
          <li v-if="!items.length" class="hint">No written answers match these filters.</li>
        </ul>
        <button v-if="items.length > shown" type="button" class="link" @click="shown += 12">Show more</button>
      </div>
    </div>
    <div class="cardside"><ThemesStart v-if="entry.q && anyWritten" :dash="dash" :q="entry.q" :other="false" /></div>
  </article>
</template>
