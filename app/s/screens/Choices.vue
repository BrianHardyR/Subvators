<script setup lang="ts">
// One answer or several from a list, with "Other" and a box to say what.
import { computed, nextTick, ref } from "vue";
import type { Question } from "@shared/form.js";
import type { Draft } from "@shared/phone.js";
import { phone, tr } from "../phone.js";

const props = defineProps<{ q: Question; answers: Draft; multi?: boolean }>();
const emit = defineEmits<{ set: [id: string, value: unknown] }>();

const options = computed(() => [
  ...(props.q.options ?? []).map((o) => ({ id: o.id, label: tr(o.label) })),
  ...(props.q.other ? [{ id: "other", label: phone.lang === "sw" ? "Nyingine" : "Other" }] : []),
]);
const picked = computed<string[]>(() => {
  const a = props.answers[props.q.id];
  return Array.isArray(a) ? a : typeof a === "string" ? [a] : [];
});
const otherOpen = computed(() => props.q.other && picked.value.includes("other"));
const otherBox = ref<HTMLInputElement | null>(null);

async function pick(id: string): Promise<void> {
  if (props.multi) {
    const a = picked.value.slice();
    const i = a.indexOf(id);
    if (i >= 0) a.splice(i, 1); else a.push(id);
    emit("set", props.q.id, a);
  } else emit("set", props.q.id, id);
  if (id === "other" && otherOpen.value) { await nextTick(); otherBox.value?.focus(); }
}
</script>

<template>
  <div class="choices">
    <div class="choices" :role="multi ? 'group' : 'radiogroup'" aria-labelledby="qtext">
      <button v-for="o in options" :key="o.id" type="button" class="choice" :class="{ multi }" :role="multi ? 'checkbox' : 'radio'"
        :aria-checked="picked.includes(o.id)" @click="pick(o.id)">
        <span class="mark" /><span>{{ o.label }}</span>
      </button>
    </div>
    <input v-if="otherOpen" ref="otherBox" type="text" aria-label="Please specify" placeholder="Please specify"
      :value="String(answers[`${q.id}_other`] ?? '')" @input="emit('set', `${q.id}_other`, ($event.target as HTMLInputElement).value)">
  </div>
</template>
