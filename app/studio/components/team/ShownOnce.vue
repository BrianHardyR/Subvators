<script setup lang="ts">
// A temporary password or enumerator code: shown once, in large letters, with how to hand it over.
defineProps<{ title: string; who: string; value: string; note: string }>();
defineEmits<{ done: [] }>();
</script>

<template>
  <section class="panel notice shown-once" aria-live="polite">
    <h2>{{ title }}</h2>
    <p>For {{ who }}:</p>
    <p class="temp">{{ value }}</p>
    <p>{{ note }}</p>
    <slot />
    <button class="link" type="button" @click="$emit('done')">Done</button>
  </section>
</template>

<style scoped>
.shown-once { display: grid; gap: 8px; }
.shown-once h2, .shown-once p { margin: 0; }
.shown-once .link { justify-self: start; }
</style>
