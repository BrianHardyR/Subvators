<script setup lang="ts">
// A standard term with its definition, shown by TermLayer on hover, focus or tap. Terms with values
// (cut-offs, significance levels) open the same bubble with the values to change.
import { computed } from "vue";
import { EDIT, custom, defOf } from "../glossary.js";
const props = defineProps<{ label: string; term?: string }>();
const key = computed(() => props.term ?? props.label);
const ed = computed(() => EDIT[key.value]);
</script>

<template>
  <button type="button" class="term" :class="{ editable: ed, custom: ed && custom(ed.key) }" :data-k="key" :aria-haspopup="ed ? 'dialog' : undefined"
    :aria-label="`${label}. ${defOf(key)}${ed ? ' Activate to change the values.' : ''}`">{{ label }}</button>
</template>
