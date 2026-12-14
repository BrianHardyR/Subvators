<script setup lang="ts">
// The top of every section page: its title, one sentence on what it is for, and its "How this works" tour.
import HowLink from "./HowLink.vue";
import type { TourName } from "@/studio/help/tours.js";
defineProps<{ title: string; lead?: string; tour?: TourName }>();
</script>

<template>
  <header class="intro">
    <h1>{{ title }}</h1>
    <p v-if="lead" class="lead">{{ lead }}</p>
    <HowLink v-if="tour" :tour="tour" />
    <slot />
  </header>
</template>
