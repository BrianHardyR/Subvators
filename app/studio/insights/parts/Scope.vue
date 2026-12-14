<script setup lang="ts">
// A chart's base line, saying exactly whom it counts. Every chart counts the people matching every filter
// except its own (crossfilter's rule: a chart doesn't narrow itself, so all its answers stay visible to
// pick from). A chart holding a filter shows that plainly: chips for the filters that do apply to it, and
// that its own pick isn't applied. The card around it is marked in the filter pills' colour (.filtering).
import { computed } from "vue";
import Icon from "@/studio/components/Icon.vue";
import type { Dashboard, Entry } from "../engine.js";
import { ordered, summary } from "../pills.js";
import { short } from "../labels.js";

const props = defineProps<{ dash: Dashboard; entry: Entry; base: number; extra?: string; who?: string }>();
const MAX = 3;
const s = computed(() => {
  props.dash.tick.value;
  const own = props.dash.selected(props.entry).length > 0;
  const others = props.dash.recentFilters().filter((x) => x !== props.entry).map((x) => x === "area"
    ? { key: "area", value: "Map area", title: "Inside the map area" }
    : { key: x.id, value: summary(x, ordered(x, [...props.dash.selected(x)])), title: short(x.title, 80) });
  return { own, others, shown: others.slice(0, MAX), more: others.length - MAX };
});
const people = computed(() => `${props.base} ${props.who ?? "respondent"}${props.base === 1 ? "" : "s"}`);
</script>

<template>
  <p class="base">Base: {{ people }}<template v-if="extra"> · {{ extra }}</template></p>
  <div v-if="s.own" class="scope own">
    <Icon name="filter" class="scopeicon" />
    <p>
      <template v-if="s.others.length">Of the people matching
        <span v-for="o in s.shown" :key="o.key" class="scopechip" :title="o.title">{{ o.value }}</span><span v-if="s.more > 0" class="scopechip more">+{{ s.more }}</span>.
      </template>
      <template v-else>Of everyone.</template>
      Your pick here filters the other charts, not this one, so every answer still shows to pick from.
    </p>
  </div>
  <p v-else-if="s.others.length" class="scope">Matching {{ s.others.length === 1 ? "your filter" : s.others.length === 2 ? "both filters" : `all ${s.others.length} filters` }}</p>
</template>
