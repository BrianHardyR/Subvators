<script setup lang="ts">
// One setting that is on or off: its name, one line saying what it does, and a switch. The whole row is
// the switch (a 44px+ target). When it can't be changed, `sub` says why; it is never just greyed out.
defineProps<{ title: string; sub?: string; on: boolean; disabled?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <li>
    <button class="lrow switchrow" type="button" role="switch" :aria-checked="on" :disabled="disabled" @click="$emit('toggle')">
      <b>{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span class="track" aria-hidden="true"><span class="knob" /></span>
    </button>
  </li>
</template>

<style scoped>
/* Settings rows have no icon: the switch is the thing to look at. */
.switchrow { grid-template-columns: minmax(0, 1fr) auto; padding-left: 16px; }
.switchrow b, .switchrow small { grid-column: 1; }
.switchrow > .track { grid-row: 1 / span 2; grid-column: 2; position: relative; width: 48px; height: 28px; border-radius: 14px; background: var(--muted); transition: background .15s; }
.switchrow > .track .knob { position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: var(--white); box-shadow: 0 1px 3px rgba(17,22,17,.25); transition: transform .15s; }
.switchrow[aria-checked=true] > .track { background: var(--forest); }
.switchrow[aria-checked=true] > .track .knob { transform: translateX(20px); }
.switchrow:disabled { cursor: default; }
.switchrow:disabled:hover { background: none; }
@media (prefers-reduced-motion: reduce) { .switchrow > .track, .switchrow > .track .knob { transition: none; } }
</style>
