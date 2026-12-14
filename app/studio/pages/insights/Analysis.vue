<script setup lang="ts">
// Analysis: "What's related" (every pair of questions tested) and "Models" (what goes with an outcome).
// Both use the respondents matching the filters, which are shared with the other sections.
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useDash } from "@/studio/insights/context.js";
import FilterBar from "@/studio/insights/parts/FilterBar.vue";
import Related from "@/studio/insights/parts/Related.vue";
import Models from "@/studio/insights/parts/Models.vue";

const dash = useDash();
const route = useRoute();
const view = computed(() => (route.query.view === "models" ? "models" : "related"));
const to = (v: string) => ({ query: { ...route.query, view: v === "related" ? undefined : v } });
</script>

<template>
  <template v-if="dash.rows.length">
    <FilterBar :dash="dash" />
    <nav class="segtabs" aria-label="Analysis">
      <RouterLink :to="to('related')" :aria-current="view === 'related' ? 'page' : undefined">What's related</RouterLink>
      <RouterLink :to="to('models')" :aria-current="view === 'models' ? 'page' : undefined">Models</RouterLink>
    </nav>
    <Related v-if="view === 'related'" />
    <Models v-else />
  </template>
  <section v-else class="panel"><h2>No answers yet</h2><p class="lead">The analysis appears here as interviews are sent.</p></section>
</template>
