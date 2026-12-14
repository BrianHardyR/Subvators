<script setup lang="ts">
// Bars across, one per answer: the bar's length is its share of the base on a fixed 0-100% scale.
// Each bar is a button that picks or unpicks its answer; answers nobody gave are still there to pick.
// Also used by the enquiries dashboard: `unit` names what is counted, and `still` shows bars that pick nothing.
import { fitWords, pct, type Key } from "../labels.js";
import type { Count } from "../filters.js";

const props = defineProps<{ groups: Count[]; base: number; picked: readonly Key[]; label: (k: Key) => string; width: number; unit?: string; still?: boolean }>();
defineEmits<{ pick: [k: Key] }>();
const share = (v: number): number => (props.base ? (100 * v) / props.base : 0);
const on = (k: Key): boolean => props.picked.includes(k);
// The answer fits its bar on one line, shortened at a word; the full answer is in the tooltip and the Table view.
const fit = (k: Key): string => fitWords(props.label(k), Math.max(8, Math.floor((props.width - 70) / 7.6)));
</script>

<template>
  <ul class="hbars">
    <li v-for="g in groups" :key="g.key">
      <component :is="still ? 'div' : 'button'" :type="still ? undefined : 'button'" class="hbar" :class="{ pickable: !still, on: on(g.key), off: picked.length > 0 && !on(g.key) }" :aria-pressed="still ? undefined : on(g.key)"
        :title="`${label(g.key)}: ${g.value} of ${base} ${unit ?? 'respondents'} (${pct(g.value, base)})`" @click="still || $emit('pick', g.key)">
        <span class="htrack"><span class="hfill" :style="{ width: `${share(g.value)}%` }" /><span class="hlab">{{ fit(g.key) }}</span></span>
        <span class="hpct">{{ pct(g.value, base) }}</span>
      </component>
    </li>
  </ul>
</template>
