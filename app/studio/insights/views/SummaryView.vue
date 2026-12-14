<script setup lang="ts">
// Summary for numbers: the median, the middle half, the range and the average, with a box plot.
import { computed } from "vue";
import { linear, quantile } from "../scale.js";

const props = defineProps<{ values: number[]; width: number }>();
const summary = computed(() => {
  const vals = [...props.values].sort((a, b) => a - b);
  if (!vals.length) return null;
  const st = { n: vals.length, min: vals[0] ?? 0, q1: quantile(vals, 0.25), med: quantile(vals, 0.5), q3: quantile(vals, 0.75), max: vals.at(-1) ?? 0, mean: vals.reduce((s, v) => s + v, 0) / vals.length };
  const w = Math.max(240, props.width), h = 64, pad = 16;
  const x = linear(st.min === st.max ? [st.min - 1, st.max + 1] : [st.min, st.max], [pad, w - pad]);
  const f = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  return { st, w, h, x, f, ticks: x.ticks(Math.max(2, Math.floor(w / 80))) };
});
</script>

<template>
  <div class="viewbox view-summary">
    <p v-if="!summary" class="hint">No answers match these filters.</p>
    <template v-else>
      <svg :width="summary.w" :height="summary.h + 22" class="boxplot" role="img"
        :aria-label="`Lowest ${summary.f(summary.st.min)}, middle half ${summary.f(summary.st.q1)} to ${summary.f(summary.st.q3)}, median ${summary.f(summary.st.med)}, highest ${summary.f(summary.st.max)}`">
        <line class="whisker" :x1="summary.x(summary.st.min)" :x2="summary.x(summary.st.max)" :y1="summary.h / 2" :y2="summary.h / 2" />
        <rect class="iqr" :x="summary.x(summary.st.q1)" :width="Math.max(2, summary.x(summary.st.q3) - summary.x(summary.st.q1))" :y="summary.h / 2 - 16" height="32" rx="4" />
        <line class="median" :x1="summary.x(summary.st.med)" :x2="summary.x(summary.st.med)" :y1="summary.h / 2 - 16" :y2="summary.h / 2 + 16" />
        <circle class="mean" :cx="summary.x(summary.st.mean)" :cy="summary.h / 2" r="4"><title>Average {{ summary.f(summary.st.mean) }}</title></circle>
        <g class="axis" :transform="`translate(0,${summary.h + 2})`">
          <line :x1="summary.x.range[0]" :x2="summary.x.range[1]" y1="0" y2="0" stroke="currentColor" />
          <g v-for="t in summary.ticks" :key="t" class="tick" :transform="`translate(${summary.x(t)},0)`"><line y2="6" stroke="currentColor" /><text y="9" dy="0.71em" text-anchor="middle" fill="currentColor">{{ t }}</text></g>
        </g>
      </svg>
      <dl class="stats-dl">
        <div><dt>Answers</dt><dd>{{ summary.st.n }}</dd></div>
        <div><dt>Median (middle)</dt><dd>{{ summary.f(summary.st.med) }}</dd></div>
        <div><dt>Middle half</dt><dd>{{ summary.f(summary.st.q1) }} to {{ summary.f(summary.st.q3) }}</dd></div>
        <div><dt>Average</dt><dd>{{ summary.f(summary.st.mean) }}</dd></div>
        <div><dt>Lowest</dt><dd>{{ summary.f(summary.st.min) }}</dd></div>
        <div><dt>Highest</dt><dd>{{ summary.f(summary.st.max) }}</dd></div>
      </dl>
      <p class="hint">The box is the middle half of the answers, the line in it the median, the dot the average.</p>
    </template>
  </div>
</template>
