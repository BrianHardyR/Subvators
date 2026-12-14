<script setup lang="ts">
// Groups for 0-10 ratings: 0-6, 7-8, 9-10, and the high share minus the low share. A group is a button
// that filters to exactly its numbers, or clears the filter when it is the one picked.
import { computed } from "vue";
import { pct, type Key } from "../labels.js";

const props = defineProps<{ values: number[]; picked: readonly Key[] }>();
defineEmits<{ set: [keys: number[]] }>();
const DEFS = [{ name: "0 to 6", keys: [0, 1, 2, 3, 4, 5, 6] }, { name: "7 or 8", keys: [7, 8] }, { name: "9 or 10", keys: [9, 10] }];
const model = computed(() => {
  const vals = props.values, f = props.picked.map(Number).sort((a, b) => a - b);
  const rows = DEFS.map((g) => {
    const n = vals.filter((v) => g.keys.includes(v)).length;
    return { ...g, n, share: vals.length ? (100 * n) / vals.length : 0, on: f.length === g.keys.length && g.keys.every((k, i) => f[i] === k) };
  });
  const share = (n: number): number => (vals.length ? Math.round((100 * n) / vals.length) : 0);
  return { rows, total: vals.length, net: vals.length ? share(rows[2]?.n ?? 0) - share(rows[0]?.n ?? 0) : 0, any: f.length > 0 };
});
</script>

<template>
  <div class="viewbox view-groups">
    <ul class="grouprows">
      <li v-for="g in model.rows" :key="g.name">
        <button type="button" class="pickable grouprow" :class="{ on: g.on, off: model.any && !g.on }" :aria-pressed="g.on" @click="$emit('set', g.on ? [] : g.keys)">
          <span class="gname">{{ g.name }}</span><span class="gtrack"><span class="gbar" :style="{ width: `${g.share}%` }" /></span><span class="pv">{{ pct(g.n, model.total) }}</span><span class="pn">{{ g.n }}</span>
        </button>
      </li>
    </ul>
    <p class="statline"><strong>{{ model.net > 0 ? "+" : "" }}{{ model.net }}</strong> = the share who gave 9 or 10 minus the share who gave 0 to 6 (from −100 to +100). Tap a group to filter.</p>
  </div>
</template>
