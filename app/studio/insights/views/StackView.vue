<script setup lang="ts">
// One bar split into the answers, adding up to 100% of those who answered, with a legend. Segments and
// legend rows both pick or unpick their answer; the legend rows are the buttons for keyboards.
import { pct, type Key } from "../labels.js";
import type { Count } from "../filters.js";
import { inkOn } from "../scale.js";

const props = defineProps<{ groups: Count[]; base: number; picked: readonly Key[]; label: (k: Key) => string; colour: (k: Key) => string }>();
defineEmits<{ pick: [k: Key] }>();
const on = (k: Key): boolean => props.picked.includes(k);
const off = (k: Key): boolean => props.picked.length > 0 && !on(k);
const share = (v: number): number => (props.base ? (100 * v) / props.base : 0);
</script>

<template>
  <div class="viewbox view-stack">
    <div class="stackbar" role="img" :aria-label="groups.map((g) => `${label(g.key)} ${pct(g.value, base)}`).join(', ')">
      <template v-for="g in groups" :key="g.key">
        <button v-if="g.value" type="button" class="stackseg" :class="{ on: on(g.key), off: off(g.key) }" tabindex="-1" :title="`${label(g.key)}: ${g.value} of ${base} (${pct(g.value, base)})`"
          :style="{ flexBasis: `${share(g.value)}%`, background: colour(g.key), color: inkOn(colour(g.key)) }" @click="$emit('pick', g.key)">
          <span v-if="share(g.value) >= 9">{{ pct(g.value, base) }}</span>
        </button>
      </template>
    </div>
    <ul class="pielegend">
      <li v-for="g in groups" :key="g.key">
        <button type="button" class="pickable pieitem" :class="{ on: on(g.key), off: off(g.key) }" :aria-pressed="on(g.key)" @click="$emit('pick', g.key)">
          <span class="sw" :style="{ background: colour(g.key) }" /><span class="pl">{{ label(g.key) }}</span><span class="pv">{{ pct(g.value, base) }}</span><span class="pn">{{ g.value }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
