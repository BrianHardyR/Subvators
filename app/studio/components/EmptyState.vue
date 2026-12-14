<script setup lang="ts">
// What a list, a page or a search shows when it has nothing: an icon that says what is missing, one
// short line, an optional next step in words, and optional buttons (the default slot) to take it.
import Icon, { type IconName } from "./Icon.vue";

defineProps<{ icon: IconName; title: string; body?: string }>();
</script>

<template>
  <div class="emptystate">
    <span class="emptyic" aria-hidden="true"><Icon :name="icon" /></span>
    <p class="emptytitle">{{ title }}</p>
    <p v-if="body" class="emptybody">{{ body }}</p>
    <div v-if="$slots.default" class="emptyactions"><slot /></div>
  </div>
</template>
