<script setup lang="ts">
// Questions: one card per question, in the order they were asked. "Break down by" splits every card
// by another question, with a test of the difference.
import { computed } from "vue";
import { useDash } from "@/studio/insights/context.js";
import FilterBar from "@/studio/insights/parts/FilterBar.vue";
import ChartCard from "@/studio/insights/parts/ChartCard.vue";
import QuotesCard from "@/studio/insights/parts/QuotesCard.vue";

const dash = useDash();
const entries = computed(() => dash.bySection("questions"));
const questions = computed(() => entries.value.filter((e) => e.kind !== "themes"));
function jump(e: Event): void {
  const sel = e.target as HTMLSelectElement;
  document.getElementById(`q-${sel.value}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  sel.value = "";
}
</script>

<template>
  <template v-if="dash.rows.length">
    <FilterBar :dash="dash" breakdown />
    <section class="block" aria-labelledby="h-questions">
      <header class="blockhead">
        <h2 id="h-questions">Questions</h2>
        <p class="lead">{{ questions.length }} questions, in the order they were asked{{ entries.length > questions.length ? ", with AI themes after the answers they group" : "" }}.</p>
        <select aria-label="Jump to a question" @change="jump">
          <option value="">Jump to a question…</option>
          <option v-for="e in questions" :key="e.id" :value="e.q?.id">{{ e.sub.split(" · ")[0] }}  {{ e.title.slice(0, 70) }}</option>
        </select>
      </header>
      <div class="qlist">
        <template v-for="e in entries" :key="e.id">
          <QuotesCard v-if="e.kind === 'quotes'" :dash="dash" :entry="e" />
          <ChartCard v-else :dash="dash" :entry="e" />
        </template>
      </div>
    </section>
  </template>
  <section v-else class="panel"><h2>No answers yet</h2><p class="lead">Charts appear here as interviews are sent.</p></section>
</template>
