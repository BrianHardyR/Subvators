<script setup lang="ts">
// An enumerator signs this phone in with the code their supervisor gave them (once per phone).
import { ref } from "vue";
import { goHome, phone, signInWith, tr } from "../phone.js";

const code = ref("");
const busy = ref(false);
const error = ref("");

async function submit(): Promise<void> {
  if (busy.value) return;
  error.value = "";
  busy.value = true;
  try {
    await signInWith(code.value);
  } catch (e) {
    error.value = navigator.onLine ? (e instanceof Error ? e.message : String(e)) : "Signing in needs signal once. After that the phone works offline.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <h1>{{ tr(phone.form?.title) }}</h1>
  <p class="muted">Enter the code your supervisor gave you. You only need to do this once on this phone.</p>
  <form novalidate @submit.prevent="submit">
    <label for="code" class="label">Enumerator code</label>
    <input id="code" v-model="code" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="text" placeholder="abc-123">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button type="submit" class="button" :disabled="busy" :aria-busy="busy || undefined">
      <template v-if="busy"><span class="spin" aria-hidden="true" /><span>Checking the code…</span></template>
      <template v-else>Sign in this phone</template>
    </button>
  </form>
  <button v-if="phone.form?.mode === 'both'" type="button" class="link" @click="goHome">Back: I'm answering for myself</button>
</template>

<style scoped>
form { display: grid; gap: 10px; }
</style>
