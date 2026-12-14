<script setup lang="ts">
// The figures as a table. Each answer is a button that picks or unpicks it.
import { pct, type Key } from "../labels.js";
import type { Count } from "../filters.js";

const props = defineProps<{ groups: Count[]; base: number; picked: readonly Key[]; label: (k: Key) => string }>();
defineEmits<{ pick: [k: Key] }>();
const on = (k: Key): boolean => props.picked.includes(k);
</script>

<template>
  <div class="viewbox view-table">
    <div class="scroll">
      <table class="plaintable">
        <thead><tr><th>Answer</th><th>Respondents</th><th>%</th></tr></thead>
        <tbody>
          <tr v-for="g in groups" :key="g.key" :class="{ on: on(g.key), off: picked.length > 0 && !on(g.key) }">
            <td><button type="button" class="link" :aria-pressed="on(g.key)" @click="$emit('pick', g.key)">{{ label(g.key) }}</button></td>
            <td>{{ g.value }}</td><td>{{ pct(g.value, base) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
