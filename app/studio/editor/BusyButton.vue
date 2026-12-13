<script setup lang="ts">
// A button that shows a spinner and a "working" label while its request runs.
defineProps<{ busy: boolean; label: string; busyLabel: string }>();
</script>

<template>
  <button type="button" :disabled="busy" :aria-busy="busy">
    <span v-if="busy" class="spin busy-spin" aria-hidden="true" />{{ busy ? busyLabel : label }}
  </button>
</template>

<style scoped>
.busy-spin { margin-right: 8px; }
</style>
