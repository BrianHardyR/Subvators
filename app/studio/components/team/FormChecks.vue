<script setup lang="ts">
// Tick boxes for the forms enumerators collect answers for, each showing its title and link.
import SectionList from "@/studio/components/SectionList.vue";
import type { CodeForm } from "@shared/api/team.js";

defineProps<{ forms: CodeForm[]; heading: string; disabled?: boolean; busy?: string | null }>();
const picked = defineModel<string[]>({ required: true });
defineEmits<{ toggle: [form: string, on: boolean] }>();
const state = (f: CodeForm): string => (f.status === "published" ? "" : f.status === "closed" ? " (closed)" : " (draft)");
</script>

<template>
  <SectionList :heading="heading">
    <li v-if="!forms.length" class="static"><small>No forms are filled in by enumerators yet. Make one under Forms, set to enumerators or both.</small></li>
    <li v-for="f in forms" :key="f.id">
      <label class="check formcheck">
        <input
          v-model="picked" type="checkbox" :value="f.id" :disabled="disabled || busy === f.id"
          @change="$emit('toggle', f.id, ($event.target as HTMLInputElement).checked)"
        >
        <span><span>{{ f.title }}{{ state(f) }}</span><small>/s/{{ f.id }}</small></span>
      </label>
    </li>
  </SectionList>
</template>

<style scoped>
.formcheck { display: flex; align-items: center; gap: var(--space-3); padding: var(--row-pad-y) var(--row-pad-x); margin: 0; font-weight: 400; cursor: pointer; }
.formcheck > span { display: grid; gap: 2px; min-width: 0; }
.formcheck small { color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
.formcheck input { flex: none; }
</style>
