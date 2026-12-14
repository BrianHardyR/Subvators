<script setup lang="ts">
// The team has closed the form: say so, and keep sending interviews still saved on this phone.
import { computed } from "vue";
import { phone, signedIn } from "../phone.js";
import WaitingNote from "./WaitingNote.vue";

const enumerator = computed(() => {
  const mode = phone.closed?.mode ?? phone.form?.mode;
  return mode === "interviewer" || (mode === "both" && signedIn());
});
</script>

<template>
  <h1>This survey has closed</h1>
  <p class="muted">{{ enumerator ? "The team has closed this form, so new interviews can't be started. Check with your supervisor." : "Thank you for your interest." }}</p>
  <WaitingNote />
</template>
