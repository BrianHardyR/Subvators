<script setup lang="ts">
// Running total of interviews, day by day.
import { computed } from "vue";
import type { Count } from "../filters.js";
import type { Key } from "../labels.js";
import { linear, niceMax } from "../scale.js";

const props = defineProps<{ groups: Count[]; label: (k: Key) => string; width: number }>();
const total = computed(() => {
  const n = props.groups.length;
  if (!n) return null;
  let run = 0;
  const pts = props.groups.map((g) => { run += g.value; return { k: String(g.key), n: g.value, total: run }; });
  const w = Math.max(240, props.width), h = 210, m = { t: 12, r: 12, b: 28, l: 40 };
  const xAt = (i: number): number => (n < 2 ? (m.l + w - m.r) / 2 : m.l + ((w - m.l - m.r) * i) / (n - 1));
  const y = linear([0, niceMax(Math.max(1, run))], [h - m.b, m.t]);
  const every = Math.max(1, Math.ceil((n * 56) / Math.max(1, w - 52)));
  const path = pts.map((p, i) => `${i ? "L" : "M"}${xAt(i).toFixed(1)},${y(p.total).toFixed(1)}`).join("");
  return { pts, run, w, h, m, xAt, y, path, every, yTicks: y.ticks(4).filter((t) => Number.isInteger(t)) };
});
</script>

<template>
  <div v-if="total" class="viewbox view-total">
    <svg :width="total.w" :height="total.h" class="runtotal" role="img" :aria-label="`${total.run} interviews by ${label(total.pts.at(-1)?.k ?? '')}`">
      <g class="axis" :transform="`translate(0,${total.h - total.m.b})`">
        <line :x1="total.m.l" :x2="total.w - total.m.r" stroke="currentColor" />
        <template v-for="(p, i) in total.pts" :key="p.k">
          <g v-if="i % total.every === 0" class="tick" :transform="`translate(${total.xAt(i)},0)`"><line y2="6" stroke="currentColor" /><text y="9" dy="0.71em" text-anchor="middle" fill="currentColor">{{ label(p.k) }}</text></g>
        </template>
      </g>
      <g class="axis" :transform="`translate(${total.m.l},0)`">
        <line :y1="total.m.t" :y2="total.h - total.m.b" stroke="currentColor" />
        <g v-for="t in total.yTicks" :key="t" class="tick" :transform="`translate(0,${total.y(t)})`"><line x2="-6" stroke="currentColor" /><text x="-9" dy="0.32em" text-anchor="end" fill="currentColor">{{ t }}</text></g>
      </g>
      <path class="runline" :d="total.path" />
      <circle v-for="(p, i) in total.pts" :key="p.k" :cx="total.xAt(i)" :cy="total.y(p.total)" r="4"><title>{{ label(p.k) }}: {{ p.total }} so far ({{ p.n }} that day)</title></circle>
    </svg>
  </div>
</template>
