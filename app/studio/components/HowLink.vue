<script setup lang="ts">
// "How this works": walks through the page on screen, in place (app/studio/help/tours.ts). It never leaves the
// page, so whatever was typed, picked or scrolled to stays put; the tour's last step offers the full guide.
import { useTour, type TourName } from "@/studio/help/tours.js";
const props = defineProps<{ tour: TourName; label?: string }>();
const start = useTour();
</script>

<template>
  <button class="how" type="button" aria-haspopup="dialog" @click="start(props.tour, { force: true })">{{ label ?? "How this works" }}</button>
</template>
