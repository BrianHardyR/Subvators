<script setup lang="ts">
// The top of every section page: its title, one sentence on what it is for, and its guide.
import { RouterLink } from "vue-router";
defineProps<{ title: string; lead?: string; guide?: string }>();
</script>

<template>
  <header class="intro">
    <h1>{{ title }}</h1>
    <p v-if="lead" class="lead">{{ lead }}</p>
    <RouterLink v-if="guide" class="how" :to="{ name: 'guide', params: { guide } }">How this works</RouterLink>
    <slot />
  </header>
</template>
