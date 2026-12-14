<script setup lang="ts">
// A ring split into the answers, with a legend. Slices and legend rows both pick or unpick their answer;
// the legend rows are the buttons for keyboards and screen readers, and list answers nobody gave too.
import { computed } from "vue";
import { pct, type Key } from "../labels.js";
import type { Count } from "../filters.js";

const props = defineProps<{ groups: Count[]; base: number; picked: readonly Key[]; label: (k: Key) => string; colour: (k: Key) => string; width: number }>();
defineEmits<{ pick: [k: Key] }>();
const on = (k: Key): boolean => props.picked.includes(k);
const off = (k: Key): boolean => props.picked.length > 0 && !on(k);
const size = computed(() => Math.max(140, Math.min(240, props.width < 520 ? props.width : props.width * 0.45)));

// Slices clockwise from twelve o'clock, as a ring (outer radius R, inner r).
const slices = computed(() => {
  const d = size.value, R = d / 2 - 4, r = d * 0.28, c = d / 2, total = props.groups.reduce((s, g) => s + g.value, 0);
  const pt = (a: number, rad: number): string => `${(c + rad * Math.sin(a)).toFixed(2)} ${(c - rad * Math.cos(a)).toFixed(2)}`;
  let a0 = 0;
  return props.groups.filter((g) => g.value > 0).map((g) => {
    const a1 = a0 + (2 * Math.PI * g.value) / total;
    // A whole ring can't be one arc: draw it as two halves.
    const path = g.value === total
      ? `M${pt(0, R)}A${R} ${R} 0 1 1 ${pt(Math.PI, R)}A${R} ${R} 0 1 1 ${pt(0, R)}M${pt(0, r)}A${r} ${r} 0 1 0 ${pt(Math.PI, r)}A${r} ${r} 0 1 0 ${pt(0, r)}Z`
      : `M${pt(a0, R)}A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1, R)}L${pt(a1, r)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 0 ${pt(a0, r)}Z`;
    a0 = a1;
    return { g, path };
  });
});
</script>

<template>
  <div class="piebox">
    <svg class="pie" :width="size" :height="size" :viewBox="`0 0 ${size} ${size}`" role="img" :aria-label="groups.map((g) => `${label(g.key)} ${pct(g.value, base)}`).join(', ')">
      <path v-for="s in slices" :key="s.g.key" class="slice" :class="{ on: on(s.g.key), off: off(s.g.key) }" :d="s.path" fill-rule="evenodd"
        :style="{ fill: off(s.g.key) ? undefined : colour(s.g.key) }" @click="$emit('pick', s.g.key)">
        <title>{{ label(s.g.key) }}: {{ s.g.value }} of {{ base }} respondents ({{ pct(s.g.value, base) }})</title>
      </path>
    </svg>
    <ul class="pielegend">
      <li v-for="g in groups" :key="g.key">
        <button type="button" class="pickable pieitem" :class="{ on: on(g.key), off: off(g.key) }" :aria-pressed="on(g.key)" @click="$emit('pick', g.key)">
          <span class="sw" :style="{ background: colour(g.key) }" /><span class="pl">{{ label(g.key) }}</span><span class="pv">{{ pct(g.value, base) }}</span><span class="pn">{{ g.value }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
