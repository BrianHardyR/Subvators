<script setup lang="ts">
// What respondents wrote for "Other", most common first, with the AI themes action for them.
import { computed } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import ThemesStart from "./ThemesStart.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const items = computed(() => {
  props.dash.tick.value;
  const key = `${props.entry.q?.id}_other`;
  const counts = new Map<string, { text: string; n: number }>();
  for (const d of props.dash.rowsExcept(props.entry)) {
    const v = d.r.a[key];
    if (typeof v !== "string" || !v.trim()) continue;
    const k = v.trim().toLowerCase(), c = counts.get(k) ?? { text: v.trim(), n: 0 };
    c.n++;
    counts.set(k, c);
  }
  const list = [...counts.values()].sort((a, b) => b.n - a.n);
  return { total: list.reduce((s, c) => s + c.n, 0), list: list.slice(0, 40) };
});
// Grouping is offered once anyone has written an "Other" answer, whatever the filters, until it is done
// (the themes are then drawn in the card, ThemeBlock.vue).
const grouped = props.dash.entries.some((x) => x.within === props.entry.id);
const anyWritten = props.dash.rows.some((d) => { const v = d.r.a[`${props.entry.q?.id}_other`]; return typeof v === "string" && v.trim() !== ""; });
</script>

<template>
  <details class="others">
    <summary>“Other” answers ({{ items.total }})</summary>
    <ul class="quotes small"><li v-for="c in items.list" :key="c.text">{{ c.text }}{{ c.n > 1 ? ` (${c.n})` : "" }}</li></ul>
    <ThemesStart v-if="entry.q && anyWritten && !grouped" :dash="dash" :q="entry.q" :other="true" />
  </details>
</template>
