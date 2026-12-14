<script setup lang="ts">
// The frame every screen shares: the form's name, whether the phone has signal, and progress through the questions.
import { nextTick, onMounted, watch } from "vue";
import { online, storage } from "./outbox.js";
import { boot, mainTitle, phone, shownQuestions } from "./phone.js";
import Home from "./screens/Home.vue";
import SignIn from "./screens/SignIn.vue";
import QuestionScreen from "./screens/Question.vue";
import Done from "./screens/Done.vue";
import Closed from "./screens/Closed.vue";
import WaitingNote from "./screens/WaitingNote.vue";

const progress = (): number => {
  const n = shownQuestions().length;
  return n && phone.interview ? Math.round((phone.interview.at / n) * 100) : 0;
};

// Each new screen starts at the top, in the right language and direction, with its heading focused for screen readers.
watch(() => [phone.screen, phone.interview?.at, phone.lang], async () => {
  document.documentElement.lang = phone.lang || "en";
  document.documentElement.dir = phone.lang === "ar" ? "rtl" : "ltr";
  await nextTick();
  window.scrollTo(0, 0);
  const h = document.querySelector<HTMLElement>("main h1, main h2");
  if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
}, { flush: "post" });

onMounted(() => { void boot(); });
</script>

<template>
  <header class="top">
    <span class="brand"><img src="/img/logo-96.png" alt="" width="36" height="36"><span>{{ mainTitle() || "Subvators survey" }}</span></span>
    <span class="net" :class="{ off: !online }" aria-live="polite">{{ online ? "Online" : "Offline: saving on phone" }}</span>
  </header>
  <div v-if="phone.screen === 'question'" class="progress"><i :style="{ width: `${progress()}%` }" /></div>
  <main class="wrap">
    <p v-if="storage === 'blocked'" class="note error" role="status">This form is open in another tab. Close the other tabs of this form so answers can be kept on this phone. Until then they are sent, but not kept here.</p>
    <p v-else-if="storage === 'none'" class="note error" role="status">This phone won't let the form keep answers. They are being sent, but can't be kept on this phone, so stay online until they're sent.</p>
    <p v-if="phone.screen === 'loading'" class="muted loading-line" role="status"><span class="spin" aria-hidden="true" />Opening the form…</p>
    <template v-else-if="phone.screen === 'missing'">
      <h1>Form not found</h1>
      <p class="muted">Check the link you were given.</p>
    </template>
    <template v-else-if="phone.screen === 'cant-open'">
      <h1>Can't open the form</h1>
      <p class="muted">{{ phone.message }}</p>
      <WaitingNote />
    </template>
    <Closed v-else-if="phone.screen === 'closed'" />
    <Home v-else-if="phone.screen === 'home'" />
    <SignIn v-else-if="phone.screen === 'sign-in'" />
    <QuestionScreen v-else-if="phone.screen === 'question' && phone.interview" :key="`${phone.interview.uid}-${phone.interview.at}`" />
    <Done v-else-if="phone.screen === 'done'" />
  </main>
</template>
