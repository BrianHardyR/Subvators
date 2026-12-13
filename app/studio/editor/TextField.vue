<script setup lang="ts">
// A text box bound to one language of a translated text ({en: "...", sw: "..."}): the language on screen.
// In a translation, the main language's words sit above the box. Listeners and aria-* go to the box.
import { computed, h, useAttrs, useId } from "vue";
import type { Text } from "@shared/form.js";
import { useEditor } from "./state.js";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: Text | null; label?: string; hint?: string; multiline?: boolean; rows?: number; placeholder?: string; bare?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: Text] }>();
const attrs = useAttrs();
const ed = useEditor();
const id = useId();

const source = computed(() => props.modelValue?.[ed.main.value] || `(no ${ed.name(ed.main.value)} text)`);

function onInput(e: Event): void {
  const v = (e.target as HTMLInputElement | HTMLTextAreaElement).value;
  const next: Text = { ...(props.modelValue ?? {}) };
  if (v.trim()) next[ed.st.lang] = v; else delete next[ed.st.lang];
  emit("update:modelValue", next);
  ed.changed();
}

const Box = () => h(props.multiline ? "textarea" : "input", {
  ...attrs,
  id,
  ...(props.multiline ? { rows: props.rows ?? 2 } : { type: "text" }),
  value: props.modelValue?.[ed.st.lang] ?? "",
  placeholder: props.placeholder,
  dir: ed.other.value ? (ed.st.lang === "ar" ? "rtl" : "auto") : undefined,
  lang: ed.st.lang,
  onInput,
});
</script>

<template>
  <div v-if="!bare" class="field">
    <label :for="id">{{ label }}</label>
    <p v-if="hint" class="hint">{{ hint }}</p>
    <div v-if="ed.other.value" class="pair"><p class="source">{{ source }}</p><Box /></div>
    <Box v-else />
  </div>
  <div v-else-if="ed.other.value" class="pair"><p class="source">{{ source }}</p><Box /></div>
  <Box v-else />
</template>
