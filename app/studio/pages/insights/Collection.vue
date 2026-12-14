<script setup lang="ts">
// The collection: when, where and by whom the interviews were done, which links they came through,
// and how many were finished. Every chart filters every other one, here and in the other sections.
import { computed } from "vue";
import { useDash } from "@/studio/insights/context.js";
import FilterBar from "@/studio/insights/parts/FilterBar.vue";
import ChartCard from "@/studio/insights/parts/ChartCard.vue";
import MapCard from "@/studio/insights/parts/MapCard.vue";
import EnumeratorTable from "@/studio/insights/parts/EnumeratorTable.vue";

const dash = useDash();
const entries = computed(() => dash.bySection("collection"));
const hasMap = dash.rows.some((x) => x.r.lat != null);
const codes = (id: string): boolean => dash.D.enumerators.length > 0 && (id === "row:e" || (id === "row:link" && dash.D.form.mode === "both"));
</script>

<template>
  <template v-if="dash.rows.length">
    <FilterBar :dash="dash" />
    <section class="block" aria-labelledby="h-collection">
      <header class="blockhead"><h2 id="h-collection">The collection</h2><p class="lead">When, where and by whom the interviews were done, and how many were finished.</p></header>
      <div class="bento">
        <template v-for="(e, i) in entries" :key="e.id">
          <ChartCard :dash="dash" :entry="e">
            <template v-if="codes(e.id)" #side>
              <details class="datatable"><summary>Codes and when each last sent</summary><EnumeratorTable :enumerators="dash.D.enumerators" /></details>
            </template>
          </ChartCard>
          <MapCard v-if="hasMap && i === (entries[0]?.id === 'day' ? 0 : -1)" :dash="dash" />
        </template>
        <MapCard v-if="hasMap && entries[0]?.id !== 'day'" :dash="dash" />
      </div>
    </section>
  </template>
  <section v-else class="panel"><h2>No answers yet</h2><p class="lead">Charts appear here as interviews are sent.</p></section>
</template>
