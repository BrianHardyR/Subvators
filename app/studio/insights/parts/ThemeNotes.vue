<script setup lang="ts">
// Beside a theme chart: what each theme means, with examples, where the grouping came from, and Regenerate.
import { computed } from "vue";
import BusyButton from "@/studio/editor/BusyButton.vue";
import type { Dashboard } from "../engine.js";
import { NOT_THEMED_LABEL, wrote, type ThemeGroup } from "../themes.js";
import { useThemeRun } from "../theme-run.js";

const props = defineProps<{ dash: Dashboard; group: ThemeGroup }>();
const t = useThemeRun(props.dash, props.group.q, props.group.other);
const info = computed(() => {
  const r = props.group.reply;
  const since = r.savedAt ? ` on ${new Date(r.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "";
  const g = props.group, left = props.dash.rows.some((d) => wrote(g, d.r.a) && !g.of.has(d.r.uid));
  const none = left ? ` “${NOT_THEMED_LABEL}” is answers the AI left out and answers sent after grouping.` : "";
  return `Grouped by AI from ${r.grouped} of ${r.total} answers${since}.${none} Check the examples before quoting.`;
});
</script>

<template>
  <div class="themes">
    <h3>What the themes mean</h3>
    <ul class="themerows">
      <li v-for="(x, i) in group.themes" :key="i">
        <strong>{{ group.names[i] }}</strong>
        <p class="hint">{{ x.description }}</p>
        <details v-if="x.examples.length"><summary>Examples</summary><ul class="quotes small"><li v-for="(e, j) in x.examples" :key="j">{{ e }}</li></ul></details>
      </li>
    </ul>
    <p v-if="group.reply.note" class="note">AI note: {{ group.reply.note }}</p>
    <p class="hint themeinfo">{{ info }}</p>
    <p v-if="t.problem.value" class="error">{{ t.problem.value }}</p>
    <div class="themetools"><BusyButton class="button outline small" :busy="t.busy.value" label="Regenerate themes" busy-label="Grouping… about 20 seconds" @click="t.remake()" /></div>
  </div>
</template>
