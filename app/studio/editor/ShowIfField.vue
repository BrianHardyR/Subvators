<script setup lang="ts">
// "Only show this question if" an earlier question has one of the chosen answers.
import { computed, useId } from "vue";
import type { Question } from "@shared/form.js";
import CheckBox from "./CheckBox.vue";
import { hasOptions } from "./constants.js";
import { answersOf } from "./model.js";
import { useEditor } from "./state.js";

const props = defineProps<{ q: Question; i: number }>();
const ed = useEditor();
const id = useId();

const earlier = computed(() => ed.st.def.questions.slice(0, props.i).filter((x) => hasOptions(x) || x.type === "consent"));
const current = computed(() => (props.q.showIf ? Object.keys(props.q.showIf)[0] ?? "" : ""));
const target = computed(() => ed.st.def.questions.find((x) => x.id === current.value));
const chosen = computed(() => ([] as string[]).concat(props.q.showIf?.[current.value] ?? []));

function pick(e: Event): void {
  const v = (e.target as HTMLSelectElement).value;
  if (v) props.q.showIf = { [v]: [] }; else delete props.q.showIf;
  ed.changed();
}
function toggle(answer: string, on: boolean): void {
  const list = chosen.value.filter((x) => x !== answer);
  if (on) list.push(answer);
  props.q.showIf = { [current.value]: list };
}
</script>

<template>
  <div class="field">
    <label :for="id" class="label">Only show this question if</label>
    <select :id="id" :value="current" @change="pick">
      <option value="">Always show it</option>
      <option v-for="x in earlier" :key="x.id" :value="x.id">{{ x.id }}: {{ (x.text[ed.main.value] || "").slice(0, 60) }}</option>
    </select>
    <div v-if="target" class="checksrow">
      <p class="hint">…the answer to {{ current }} is any of:</p>
      <CheckBox v-for="a in answersOf(ed.st.def, target)" :key="a.id" :label="a.label" :checked="chosen.includes(a.id)" @change="toggle(a.id, $event)" />
    </div>
  </div>
</template>
