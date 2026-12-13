<script setup lang="ts">
// A question's answers. Enter goes to the next answer (adding one at the end); pasting a list makes one
// answer per line, filling empty ones first. Scales can start from a common answer set.
import { nextTick, ref } from "vue";
import type { Question } from "@shared/form.js";
import { confirmDialog } from "@/lib/dialog.js";
import TextField from "./TextField.vue";
import { SCALES } from "./constants.js";
import { answersFrom, blankAnswer, hasText, keyOf, nameAnswer, pastedLines, renameAnswer } from "./model.js";
import { useEditor } from "./state.js";

const props = defineProps<{ q: Question }>();
const ed = useEditor();
const list = ref<HTMLElement | null>(null);
const preset = ref("");

const opts = () => props.q.options ?? [];

async function focusAnswer(j: number): Promise<void> {
  await nextTick();
  list.value?.querySelectorAll<HTMLInputElement>(".optrow input")[j]?.focus();
}

function add(at: number): void {
  const q = props.q;
  if (!q.options) q.options = [];
  q.options.splice(at, 0, blankAnswer(q));
  ed.changed();
  void focusAnswer(at);
}

function remove(j: number): void {
  const o = opts()[j];
  if (!o || opts().length <= 2) return;
  props.q.options?.splice(j, 1);
  renameAnswer(ed.st.def, props.q, o.id, null);
  ed.changed();
}

function onEnter(e: KeyboardEvent, j: number): void {
  if (e.isComposing) return;
  e.preventDefault();
  const input = e.target as HTMLInputElement;
  const last = j === opts().length - 1;
  input.blur();
  if (!last) { void focusAnswer(j + 1); return; }
  if (input.value.trim()) add(j + 1);
}

function onPaste(e: ClipboardEvent, j: number): void {
  const lines = pastedLines(e.clipboardData?.getData("text") ?? "");
  if (lines.length < 2 || ed.other.value) return;
  e.preventDefault();
  const q = props.q, all = opts(), main = ed.main.value;
  // Fill this answer and any empty ones right after it, then add the rest.
  let at = j;
  const rest = [...lines];
  while (rest.length && at < all.length && (at === j || !hasText(all[at]?.label))) {
    const o = all[at];
    const words = rest.shift();
    if (o && words) { o.label = { ...o.label, [main]: words }; nameAnswer(ed.st.def, q, o); }
    at++;
  }
  all.splice(at, 0, ...answersFrom(rest, main, all.map((x) => x.id)));
  ed.changed();
  void focusAnswer(j + lines.length - 1);
  ed.say(`Added ${lines.length - 1} more answers from the pasted list.`, "ok");
}

async function useScale(): Promise<void> {
  const sc = SCALES[Number(preset.value)];
  if (!preset.value || !sc) return;
  const [name, words] = sc;
  const q = props.q;
  if (opts().some((o) => hasText(o.label))) {
    const yes = await confirmDialog({ title: "Replace the answers?", body: `The ${opts().length} answers to this question are replaced with the ${name.toLowerCase()} scale.`, list: words, ok: "Replace answers" });
    if (!yes) { preset.value = ""; return; }
  }
  for (const o of opts()) renameAnswer(ed.st.def, q, o.id, null);
  q.options = answersFrom(words, ed.main.value);
  preset.value = "";
  ed.changed();
  ed.say(`Answers set to the ${name.toLowerCase()} scale${ed.st.def.languages.length > 1 ? ". Add the translations for the other languages." : ". Edit any of them."}`, "ok");
}
</script>

<template>
  <div v-if="ed.other.value">
    <TextField v-for="(o, j) in opts()" :key="keyOf(o)" v-model="o.label" :label="`Answer ${j + 1}`" />
  </div>
  <div v-else ref="list" class="options">
    <p class="label">{{ q.type === "scale" ? "Answers, lowest first" : "Answers" }}</p>
    <div v-for="(o, j) in opts()" :key="keyOf(o)" class="optrow">
      <TextField
        v-model="o.label" bare :aria-label="`Answer ${j + 1}`"
        @keydown.enter="onEnter($event, j)" @paste="onPaste($event, j)" @blur="nameAnswer(ed.st.def, q, o)"
      />
      <button type="button" class="link danger" :aria-label="`Remove answer ${j + 1}`" :disabled="opts().length <= 2" @click="remove(j)">Remove</button>
    </div>
    <div class="optacts">
      <button type="button" class="link" @click="add(opts().length)">Add an answer</button>
      <select v-if="q.type === 'scale'" v-model="preset" aria-label="Fill with a common scale" @change="useScale">
        <option value="">Use a common scale…</option>
        <option v-for="([name, words], k) in SCALES" :key="name" :value="String(k)">{{ name }}: {{ words[0] }} … {{ words[words.length - 1] }}</option>
      </select>
    </div>
  </div>
</template>
