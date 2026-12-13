<script setup lang="ts">
// A list of rows (sections, items or settings) in one card, with an optional small heading above.
defineProps<{ heading?: string }>();
</script>

<template>
  <section class="rows">
    <h2 v-if="heading" class="rowshead">{{ heading }}</h2>
    <ul class="list"><slot /></ul>
  </section>
</template>
