<script setup lang="ts">
// Columns, one per day or rating number, against a count axis. Each column is a button that picks or
// unpicks its day or number; empty days and numbers can still be picked. The enquiries dashboard shows months
// with them: `unit` names what is counted, and `still` draws columns that pick nothing.
import { computed } from "vue";
import { pct, type Key } from "../labels.js";
import type { Count } from "../filters.js";
import { niceMax, ticks } from "../scale.js";

const props = defineProps<{ groups: Count[]; base: number; picked: readonly Key[]; label: (k: Key) => string; width: number; days?: boolean; unit?: string; still?: boolean }>();
defineEmits<{ pick: [k: Key] }>();
const on = (k: Key): boolean => props.picked.includes(k);
const top = computed(() => niceMax(Math.max(0, ...props.groups.map((g) => g.value))));
const yTicks = computed(() => ticks(0, top.value, 4).filter((t) => Number.isInteger(t)));
// About one date label per 56px, so they never overlap; rating numbers all show.
const every = computed(() => (props.days ? Math.max(1, Math.ceil((props.groups.length * 56) / Math.max(1, props.width - 44))) : 1));
const tip = (g: Count): string => (props.unit ? `${props.label(g.key)}: ${g.value} ${props.unit}` : props.days ? `${props.label(g.key)}: ${g.value} interviews` : `Score ${props.label(g.key)}: ${g.value} of ${props.base} (${pct(g.value, props.base)})`);
</script>

<template>
  <div class="cols">
    <div class="cy" aria-hidden="true"><span v-for="t in yTicks" :key="t" :style="{ bottom: `${(100 * t) / top}%` }">{{ t }}</span></div>
    <div class="cplot">
      <span v-for="t in yTicks" :key="t" class="cgrid" :style="{ bottom: `${(100 * t) / top}%` }" aria-hidden="true" />
      <component :is="still ? 'span' : 'button'" v-for="g in groups" :key="g.key" :type="still ? undefined : 'button'" class="col" :class="{ pickable: !still, on: on(g.key), off: picked.length > 0 && !on(g.key) }"
        :aria-pressed="still ? undefined : on(g.key)" :role="still ? 'img' : undefined" :aria-label="tip(g)" :title="tip(g)" @click="still || $emit('pick', g.key)">
        <span class="colbar" :style="{ height: `${(100 * g.value) / top}%` }" />
      </component>
    </div>
    <div class="cx" aria-hidden="true"><span v-for="(g, i) in groups" :key="g.key">{{ i % every === 0 ? label(g.key) : "" }}</span></div>
  </div>
</template>
