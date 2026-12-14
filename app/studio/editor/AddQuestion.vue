<script setup lang="ts">
// Add a question at the end: described in a few words and drafted by AI, or blank.
import { nextTick, ref, useId } from "vue";
import type { AiQuestionReply } from "@shared/api/ai.js";
import { postJson } from "@/lib/api.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import BusyButton from "./BusyButton.vue";
import { blankQuestion, normNotes } from "./model.js";
import { useEditor } from "./state.js";

const ed = useEditor();
const id = useId();
const ask = ref("");
const busy = ref(false);
const error = ref("");

async function lastCard(): Promise<HTMLElement | null> {
  await nextTick();
  const cards = document.querySelectorAll<HTMLElement>(".editor .questions .qcard");
  return cards[cards.length - 1] ?? null;
}

async function draft(): Promise<void> {
  error.value = "";
  if (!ask.value.trim()) { error.value = "Say what the question should be about."; return; }
  busy.value = true;
  try {
    const r = await postJson<AiQuestionReply>("/api/ai/question", { definition: ed.st.def, ask: ask.value });
    ed.st.def.questions.push(r.question);
    if (r.note) ed.st.notes.push(...normNotes([{ question: r.question.id, text: r.note }]));
    ask.value = "";
    ed.changed();
    (await lastCard())?.scrollIntoView({ block: "center" });
    ed.say("Question added at the end. Check it and move it where it belongs.", "ok");
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = false; }
}

async function blank(): Promise<void> {
  ed.st.def.questions.push(blankQuestion(ed.st.def));
  ed.changed();
  (await lastCard())?.querySelector("textarea")?.focus();
}
</script>

<template>
  <section class="panel addq">
    <h2>Add a question</h2>
    <div class="field">
      <label :for="id">Add a question about…</label>
      <input :id="id" v-model="ask" type="text" placeholder="e.g. how they would rate the call-in shows" @keydown.enter.prevent="draft">
    </div>
    <ErrorLine :error="error" />
    <div class="actions-row">
      <BusyButton class="button outline" :busy="busy" label="Draft it with AI" busy-label="Drafting…" @click="draft" />
      <button type="button" class="link" @click="blank">Add a blank question</button>
    </div>
  </section>
</template>

<style scoped>
.addq .actions-row { margin-top: 12px; }
</style>
