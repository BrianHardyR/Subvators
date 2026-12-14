<script setup lang="ts">
// A chart's base line, and whom it counts, labelled like the kinds on the Analysis cards: an icon and a
// glossary term (tap or hover for its definition). Every chart counts the people matching every filter
// except its own (crossfilter's rule: a chart doesn't narrow itself, so all its answers stay visible to
// pick from). A chart holding a filter says "Filters the other charts", then the other filters that
// apply to it; its card is outlined in the pills' colour (.filtering). Other charts say they match the filters.
import { computed } from "vue";
import Icon from "@/studio/components/Icon.vue";
import type { Dashboard, Entry } from "../engine.js";
import { ordered, summary } from "../pills.js";
import Term from "./Term.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry; base: number; extra?: string }>();
const s = computed(() => {
  props.dash.tick.value;
  const own = props.dash.selected(props.entry).length > 0;
  const others = props.dash.recentFilters().filter((x) => x !== props.entry)
    .map((x) => (x === "area" ? "map area" : summary(x, ordered(x, [...props.dash.selected(x)]))));
  // Two filters by name, then "+n", so the line never wraps.
  const named = others.length <= 2 ? others.join(", ") : `${others[0]} +${others.length - 1}`;
  const matching = others.length === 1 ? "Matching your filter" : others.length === 2 ? "Matching both filters" : `Matching all ${others.length} filters`;
  return { own, others, named, matching };
});
const people = computed(() => `${props.base} respondent${props.base === 1 ? "" : "s"}`);
</script>

<template>
  <p class="base">Base: {{ people }}<template v-if="extra"> · {{ extra }}</template></p>
  <p v-if="s.own" class="scope own">
    <Icon name="filter-out" class="scopeicon" />
    <span class="scopetext"><Term label="Filters the other charts" /><template v-if="s.others.length"> · for <b :title="s.others.join(', ')">{{ s.named }}</b></template></span>
  </p>
  <p v-else-if="s.others.length" class="scope">
    <Icon name="filter" class="scopeicon" />
    <span class="scopetext"><Term :label="s.matching" term="Matching filters" /></span>
  </p>
</template>
