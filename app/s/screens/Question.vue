<script setup lang="ts">
// One question per screen: the answer, then Back or Next (Finish on the last one, or when an answer ends the form).
import { computed, ref } from "vue";
import { answered, ends, inRange, rangeText } from "@shared/phone.js";
import type { Question } from "@shared/form.js";
import { consentAnswered, finish, goHome, phone, saveDraft, shownQuestions, tr } from "../phone.js";
import Choices from "./Choices.vue";
import Scores from "./Scores.vue";

const list = computed(() => shownQuestions());
const st = computed(() => phone.interview!);
const q = computed<Question | undefined>(() => list.value[st.value.at]);
// Past the last question (an answer changed which questions show): it's finished.
if (!q.value) void finish(true);

const answers = computed(() => st.value.answers);
const canGoOn = computed(() => !!q.value && !(q.value.required && !answered(q.value, answers.value)) && inRange(q.value, answers.value));
const last = computed(() => !!q.value && (ends(q.value, answers.value) || st.value.at === list.value.length - 1));
const hasRange = computed(() => q.value?.type === "number" && (q.value.min != null || q.value.max != null));
const yesNo = computed<Question | null>(() => q.value?.type === "consent"
  ? { ...q.value, options: [{ id: "yes", label: { [phone.lang]: phone.lang === "sw" ? "Ndiyo" : "Yes" } }, { id: "no", label: { [phone.lang]: phone.lang === "sw" ? "Hapana" : "No" } }], other: false }
  : null);

function set(id: string, value: unknown): void {
  const a = st.value.answers;
  if (value === undefined) delete a[id];
  else a[id] = value as never;
  saveDraft();
}
function next(): void {
  if (!q.value) return;
  if (q.value.type === "consent") consentAnswered();
  if (ends(q.value, answers.value)) { void finish(false); return; }
  st.value.at++;
  saveDraft();
}
function back(): void {
  if (st.value.at === 0) { goHome(); return; }
  st.value.at--;
  saveDraft();
}
// Stopping early asks for a second tap, so a slip doesn't end the interview.
const sure = ref(false);
function stop(): void {
  if (sure.value) { void finish(false); return; }
  sure.value = true;
}
function onNumber(e: Event): void {
  const v = (e.target as HTMLInputElement).value;
  set(q.value!.id, v === "" ? undefined : Number(v));
}
</script>

<template>
  <template v-if="q">
    <p class="label">Question {{ st.at + 1 }} of {{ list.length }}</p>
    <h2 id="qtext">{{ tr(q.text) }}</h2>
    <p v-if="q.note" class="note">{{ tr(q.note) }}</p>
    <Choices v-if="q.type === 'one' || q.type === 'scale'" :q="q" :answers="answers" @set="set" />
    <Choices v-else-if="q.type === 'many'" :q="q" :answers="answers" multi @set="set" />
    <Choices v-else-if="yesNo" :q="yesNo" :answers="answers" @set="set" />
    <Scores v-else-if="q.type === 'score'" :q="q" :answers="answers" @set="set" />
    <input v-else-if="q.type === 'number'" type="number" inputmode="decimal" aria-labelledby="qtext" :value="answers[q.id] ?? ''" :min="q.min" :max="q.max" @input="onNumber">
    <textarea v-else aria-labelledby="qtext" :value="String(answers[q.id] ?? '')" @input="set(q.id, ($event.target as HTMLTextAreaElement).value)" />
    <p v-if="hasRange && !inRange(q, answers)" class="error" role="alert">{{ rangeText(q) }}</p>
    <div class="nav">
      <button type="button" class="button outline" @click="back">Back</button>
      <button type="button" class="button" :disabled="!canGoOn" @click="next">{{ last ? "Finish" : "Next" }}</button>
    </div>
    <button v-if="st.at > 0" type="button" class="link" @click="stop">{{ st.by === "respondent" ? (sure ? "Tap again to stop and send" : "Stop here and send what I've answered") : (sure ? "Tap again to stop and save what was answered" : "Stop the interview here") }}</button>
  </template>
</template>
