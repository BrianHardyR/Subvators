<script setup lang="ts">
// One connection or stored-data line: what it is, and its state (with the technical reason behind Details).
defineProps<{ label: string; value: string; state?: "ok" | "bad" | "wait"; detail?: string }>();
</script>

<template>
  <li class="checkrow">
    <span>{{ label }}</span>
    <strong :class="state">{{ value }}</strong>
    <details v-if="detail" class="techdetail"><summary>Details for the website manager</summary><p>{{ detail }}</p></details>
  </li>
</template>

<style scoped>
.checkrow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: center; padding: var(--row-pad-y) var(--row-pad-x); }
.checkrow strong { font-weight: 700; text-align: right; }
.checkrow .ok { color: var(--forest); }
.checkrow .bad { color: var(--burgundy); }
.checkrow .wait { color: var(--muted); font-weight: 600; }
.checkrow details { grid-column: 1 / -1; }
.checkrow details p { margin: 6px 0 0; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
</style>
