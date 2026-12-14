<script setup lang="ts">
// A written question's answers from the respondents matching the filters, newest first, with who said
// it. When the answers are grouped into AI themes, tapping a theme shows that theme's answers here.
import { computed, ref } from "vue";
import type { Question } from "@shared/form.js";
import type { ResponseRow } from "@shared/api/insights.js";
import type { Dashboard } from "../engine.js";
import { answerLabels } from "../labels.js";

const props = defineProps<{ dash: Dashboard; q: Question; heading?: boolean }>();
const shown = ref(8);
const items = computed(() => (props.dash.tick.value, props.dash.written(props.q.id)));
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
  <div class="quotelist">
    <h4 v-if="heading">The answers ({{ items.length }})</h4>
    <ul class="quotes">
      <li v-for="d in items.slice(-shown).reverse()" :key="d.r.uid"><q>{{ d.r.a[q.id] }}</q><span class="who">{{ who(d.r) }}</span></li>
      <li v-if="!items.length" class="hint">No written answers match these filters.</li>
    </ul>
    <button v-if="items.length > shown" type="button" class="link" @click="shown += 12">Show more</button>
  </div>
</template>
