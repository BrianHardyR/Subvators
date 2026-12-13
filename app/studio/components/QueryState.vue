<script setup lang="ts">
// Placeholders while a read loads, its problem if it fails, and the content once it has arrived.
import { computed } from "vue";
const props = withDefaults(defineProps<{ loading: boolean; error?: unknown; label?: string; rows?: number }>(), { label: "Loading…", rows: 3 });
defineEmits<{ retry: [] }>();
const message = computed(() => (props.error instanceof Error ? props.error.message : props.error ? String(props.error) : ""));
</script>

<template>
  <div v-if="loading" class="skeleton" role="status" :aria-label="label">
    <div v-for="n in rows" :key="n" class="skel-row"><span class="skel-lines"><span class="skel skel-w60" /><span class="skel skel-w40" /></span></div>
  </div>
  <div v-else-if="message" class="problem" role="alert">
    <p class="error">{{ message }}</p>
    <button class="button small outline" type="button" @click="$emit('retry')">Try again</button>
  </div>
  <slot v-else />
</template>
