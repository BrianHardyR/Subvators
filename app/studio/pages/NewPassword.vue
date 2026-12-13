<script setup lang="ts">
// Choosing a new password: required after a temporary one, and open to anyone from Team › You (?change).
import { computed, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import { postJson } from "@/lib/api.js";
import { resetSession, useMe } from "@/studio/session.js";
import type { PasswordReply } from "@shared/api/auth.js";

document.title = "New password - Studio";
const route = useRoute();
const router = useRouter();
const me = useMe();
const voluntary = computed(() => route.query.change !== undefined && !me.data.value?.mustReset);
const current = ref("");
const next = ref("");
const again = ref("");
const busy = ref(false);
const problem = ref<unknown>(null);

async function save(): Promise<void> {
  problem.value = null;
  if (next.value !== again.value) { problem.value = new Error("The two new passwords don't match."); return; }
  busy.value = true;
  try {
    const user = await postJson<PasswordReply>("/api/auth/password", { current: current.value, next: next.value });
    resetSession(user);
    current.value = next.value = again.value = "";
    await router.replace(voluntary.value ? { name: "you" } : { name: "home" });
  } catch (err) {
    problem.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="panel">
    <h1>Choose a new password</h1>
    <p class="lead">
      <template v-if="!voluntary">You signed in with a temporary password. Choose your own before continuing. </template>
      Use at least 12 characters; a short sentence works well.
    </p>
    <form novalidate @submit.prevent="save">
      <label for="reset-current">{{ voluntary ? "Current password" : "Temporary password" }}</label>
      <input id="reset-current" v-model="current" type="password" autocomplete="current-password" required>
      <label for="reset-next">New password</label>
      <input id="reset-next" v-model="next" type="password" autocomplete="new-password" minlength="12" required>
      <label for="reset-again">New password again</label>
      <input id="reset-again" v-model="again" type="password" autocomplete="new-password" minlength="12" required>
      <ErrorLine :error="problem" />
      <button class="button" type="submit" :disabled="busy">{{ busy ? "Saving…" : "Save new password" }}</button>
      <RouterLink v-if="voluntary" class="link" :to="{ name: 'you' }">Cancel</RouterLink>
    </form>
  </section>
</template>
