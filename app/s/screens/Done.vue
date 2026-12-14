<script setup lang="ts">
// After an interview: saved on the phone, and what is happening to it (sending, sent, waiting for signal, a problem).
import { computed } from "vue";
import { interview, online } from "../outbox.js";
import { begin, goHome, phone } from "../phone.js";
import { problemFor, refusedText } from "./words.js";

// Who answered: read from the interview itself before it was cleared (an enumerator, or the respondent).
const enumerator = computed(() => phone.form?.mode === "interviewer" || (phone.form?.mode === "both" && phone.lastBy === "enumerator"));
const m = computed(() => (phone.lastUid ? interview(phone.lastUid) : null));
const kind = computed(() => {
  const x = m.value;
  if (!x) return "sent";
  if (x.refused !== null || x.status === "error") return "problem";
  if (x.paused || !online.value) return "offline";
  return x.failures ? "waiting" : "sending";
});
const problem = computed(() => (m.value?.refused != null ? refusedText(1) : problemFor(m.value?.error, Boolean(phone.preview))));
</script>

<template>
  <div class="done-mark" aria-hidden="true" />
  <h1>{{ enumerator ? "Saved on this phone" : "Thank you" }}</h1>
  <p class="sendnote" :class="[kind, { error: kind === 'problem' }]" role="status" aria-live="polite">
    <template v-if="kind === 'sending'"><span class="spin" aria-hidden="true" /><span>Sending it now…</span></template>
    <template v-else-if="kind === 'sent'"><span class="tick" aria-hidden="true">✓</span><span>Sent. It's safely with the team.</span></template>
    <template v-else-if="kind === 'offline'">No signal: it will be sent automatically when there is.</template>
    <template v-else-if="kind === 'waiting'">Couldn't send yet. It's safe on this phone and will keep trying.</template>
    <template v-else>{{ problem }}</template>
  </p>
  <button type="button" class="button" @click="enumerator ? begin() : goHome()">{{ enumerator ? "Start the next interview" : "Done" }}</button>
  <button type="button" class="link" @click="goHome">Back to the start screen</button>
</template>
