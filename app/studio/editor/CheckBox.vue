<script setup lang="ts">
// A checkbox with its words; ticking it counts as a change to the form.
import { useEditor } from "./state.js";
defineProps<{ label: string; checked: boolean }>();
const emit = defineEmits<{ change: [on: boolean] }>();
const ed = useEditor();
function onChange(e: Event): void { emit("change", (e.target as HTMLInputElement).checked); ed.changed(); }
</script>

<template>
  <label class="check"><input type="checkbox" :checked="checked" @change="onChange"><span>{{ label }}</span></label>
</template>
