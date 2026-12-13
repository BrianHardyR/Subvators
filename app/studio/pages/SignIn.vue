<script setup lang="ts">
// Signing in. "breakglass" with the setup password starts a new site; temporary passwords lead to a new one.
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import { postJson } from "@/lib/api.js";
import { resetSession } from "@/studio/session.js";
import type { SignedIn } from "@shared/api/auth.js";
import type { HealthReply } from "@shared/api/health.js";

document.title = "Sign in - Studio";
const route = useRoute();
const router = useRouter();
const email = ref("");
const password = ref("");
const busy = ref(false);
const problem = ref<unknown>(null);
const setupProblem = ref(false);

onMounted(async () => {
  // A site that isn't set up can't sign anyone in; say so before people try.
  const res = await fetch("/api/health").catch(() => null);
  const h = res ? ((await res.json().catch(() => null)) as HealthReply | null) : null;
  setupProblem.value = Boolean(h?.problems.length);
});

async function signIn(): Promise<void> {
  problem.value = null;
  busy.value = true;
  try {
    const user = await postJson<SignedIn>("/api/auth/login", { email: email.value, password: password.value });
    resetSession(user);
    password.value = "";
    const next = typeof route.query.next === "string" && route.query.next.startsWith("/") ? route.query.next : "/";
    await router.replace(user.mustReset ? { name: "new-password" } : next);
  } catch (err) {
    problem.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="panel">
    <h1>Sign in</h1>
    <p class="lead">For the Subvators team. Sign in with your email and the password your admin gave you.</p>
    <details class="firsttime">
      <summary>Setting up Studio for the first time?</summary>
      <p>Type <strong>breakglass</strong> in the Email box and use the setup password chosen when the website was put online. You'll pick your own password straight away, then you can add your team from Team › Members.</p>
      <p>Forgot your password? Ask an admin on your team to give you a new temporary one.</p>
    </details>
    <form novalidate @submit.prevent="signIn">
      <label for="login-email">Email</label>
      <input id="login-email" v-model="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="login-password">Password</label>
      <input id="login-password" v-model="password" type="password" autocomplete="current-password" required>
      <p v-if="setupProblem && !problem" class="error" role="alert">Studio isn't fully set up yet, so signing in may not work. Ask whoever manages the website to check its settings (details are under Team › Connections once someone can sign in).</p>
      <ErrorLine :error="problem" />
      <button class="button" type="submit" :disabled="busy">{{ busy ? "Signing in…" : "Sign in" }}</button>
    </form>
  </section>
</template>
