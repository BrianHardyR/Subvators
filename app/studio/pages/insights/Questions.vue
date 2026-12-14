<script setup lang="ts">
// Questions: one card per question, in the order they were asked. "Break down by" splits every card
// by another question, with a test of the difference. A written question grouped into AI themes is one
// card: the themes chart, then its answers; "Other" themes sit inside their question's card.
import { computed, nextTick, onMounted, watch } from "vue";
import { useRoute } from "vue-router";
import { useDash } from "@/studio/insights/context.js";
import FilterBar from "@/studio/insights/parts/FilterBar.vue";
import ChartCard from "@/studio/insights/parts/ChartCard.vue";
import QuotesCard from "@/studio/insights/parts/QuotesCard.vue";
import QuoteList from "@/studio/insights/parts/QuoteList.vue";

const dash = useDash();
const entries = computed(() => dash.bySection("questions").filter((e) => !e.within));
// A link to one question (#q-<id>, from search) opens the page at its card.
const route = useRoute();
async function toHash(): Promise<void> {
  if (!route.hash) return;
  await nextTick();
  document.getElementById(decodeURIComponent(route.hash.slice(1)))?.scrollIntoView({ block: "start" });
}
onMounted(toHash);
watch(() => route.hash, toHash);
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
        <p class="lead">{{ entries.length }} questions, in the order they were asked.</p>
        <select aria-label="Jump to a question" @change="jump">
          <option value="">Jump to a question…</option>
          <option v-for="e in entries" :key="e.id" :value="e.q?.id">{{ e.sub.split(" · ")[0] }}  {{ e.title.slice(0, 70) }}</option>
        </select>
      </header>
      <div class="qlist">
        <template v-for="e in entries" :key="e.id">
          <QuotesCard v-if="e.kind === 'quotes'" :dash="dash" :entry="e" />
          <ChartCard v-else :dash="dash" :entry="e">
            <template v-if="e.kind === 'themes' && e.q" #after><QuoteList :dash="dash" :q="e.q" heading /></template>
          </ChartCard>
        </template>
      </div>
    </section>
  </template>
  <section v-else class="panel"><h2>No answers yet</h2><p class="lead">Charts appear here as interviews are sent.</p></section>
</template>
