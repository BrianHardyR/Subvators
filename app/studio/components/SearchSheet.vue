<script setup lang="ts">
// Search sheet: built by the Home and search work.
defineEmits<{ close: [] }>();
</script>

<template>
  <div class="search" role="dialog" aria-modal="true" aria-label="Search">
    <button class="link" type="button" @click="$emit('close')">Close</button>
  </div>
</template>
