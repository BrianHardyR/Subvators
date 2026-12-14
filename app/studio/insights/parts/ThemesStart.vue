<script setup lang="ts">
// Beside written answers (and "Other" answers): group them into themes with AI. Once grouped, the themes
// are a chart card of their own just below, with filters and breakdowns like any question.
import { computed } from "vue";
import type { Question } from "@shared/form.js";
import BusyButton from "@/studio/editor/BusyButton.vue";
import type { Dashboard } from "../engine.js";
import { themesAnchor, useThemeRun } from "../theme-run.js";

const props = defineProps<{ dash: Dashboard; q: Question; other: boolean }>();
const t = useThemeRun(props.dash, props.q, props.other);
const count = computed(() => t.saved.value?.themes.length ?? 0);
const go = (): void => document.getElementById(themesAnchor(t.key))?.scrollIntoView({ behavior: "smooth", block: "start" });
</script>

<template>
  <div class="themes">
    <template v-if="!count">
      <p v-if="t.saved.value" class="hint">The AI found no themes in these answers{{ t.saved.value.note ? `: ${t.saved.value.note}` : "." }}</p>
      <BusyButton class="button outline small" :busy="t.busy.value" :label="t.saved.value ? 'Try grouping again (AI)' : 'Group into themes (AI)'" busy-label="Grouping… about 20 seconds" @click="t.saved.value ? t.remake() : t.make()" />
      <p v-if="t.problem.value" class="error">{{ t.problem.value }}</p>
      <p v-else-if="!t.saved.value" class="hint">Sends these answers (up to the latest 400) to the AI to group. Only the answer text goes, but that includes anything people wrote in it, such as a name. The themes then get their own chart, filters and breakdowns.</p>
    </template>
    <p v-else class="hint">
      Grouped into {{ count }} theme{{ count === 1 ? "" : "s" }} by AI.
      <button type="button" class="link" @click="go">See the themes chart</button>
    </p>
  </div>
</template>
