<script setup lang="ts">
// A problem from the last thing tried, in words, announced to screen readers.
import { computed } from "vue";
const props = defineProps<{ error: unknown }>();
const message = computed(() => (props.error instanceof Error ? props.error.message : props.error ? String(props.error) : ""));
</script>

<template>
  <p v-if="message" class="error" role="alert">{{ message }}</p>
</template>
