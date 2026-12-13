<script setup lang="ts">
// You: your own sign-in. Change your password, replay the tours, sign out.
import { ref } from "vue";
import { useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { resetSession, useMe } from "@/studio/session.js";
import { postJson } from "@/lib/api.js";
import { resetTours } from "@/lib/tour.js";
import type { LogoutReply } from "@shared/api/auth.js";

usePage({ title: "You", back: { to: { name: "team" }, label: "Team" } });
const router = useRouter();
const me = useMe();
const busy = ref(false);
const problem = ref<unknown>(null);

function replayTours(): void {
  resetTours();
  void router.push({ name: "home" });
}

async function signOut(): Promise<void> {
  busy.value = true;
  problem.value = null;
  try { await postJson<LogoutReply>("/api/auth/logout"); } catch { /* signed out on this device anyway */ }
  // TODO(editor): also forget unsaved editor copies on this device once app/studio/editor/store.ts exports forgetAll().
  resetSession(null);
  busy.value = false;
  await router.replace({ name: "sign-in" });
}
</script>

<template>
  <PageIntro title="You" lead="Your own sign-in." />
  <SectionList>
    <li v-if="me.data.value" class="static">
      <b>{{ me.data.value.name }}</b>
      <small>{{ me.data.value.email === "breakglass" ? "Setup account" : me.data.value.email }} · {{ me.data.value.role }}</small>
    </li>
    <ListRow title="Change your password" :to="{ name: 'new-password', query: { change: '' } }" />
    <ListRow title="Replay the tours" sub="Home and the form editor point out their parts again" @click="replayTours" />
  </SectionList>
  <ErrorLine :error="problem" />
  <div class="actions-row">
    <button class="button outline" type="button" :disabled="busy" @click="signOut">{{ busy ? "Signing out…" : "Sign out" }}</button>
  </div>
</template>
