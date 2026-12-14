<script setup lang="ts">
// A written question not grouped into themes yet: its answers, with the AI themes action beside them.
// Once grouped, the question is a chart card instead (ChartCard, with the answers under the themes).
import { computed } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import QuoteList from "./QuoteList.vue";
import ThemesStart from "./ThemesStart.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const qid = props.entry.q?.id ?? "";
const count = computed(() => (props.dash.tick.value, props.dash.written(qid).length));
// Grouping is offered once anyone has written an answer, whatever the filters.
const anyWritten = props.dash.rows.some((d) => { const a = d.r.a[qid]; return typeof a === "string" && a.trim() !== ""; });
</script>

<template>
  <article class="card qsec" :id="`q-${qid}`" :data-q="qid">
    <header class="cardhead">
      <h3>{{ entry.title }}</h3>
      <p class="sub">{{ entry.sub }}</p>
      <p class="base">{{ count }} written answer{{ count === 1 ? "" : "s" }}</p>
    </header>
    <div class="cardbody"><QuoteList v-if="entry.q" :dash="dash" :q="entry.q" /></div>
    <div class="cardside"><ThemesStart v-if="entry.q && anyWritten" :dash="dash" :q="entry.q" :other="false" /></div>
  </article>
</template>
