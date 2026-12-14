<script setup lang="ts">
// You: your own sign-in and what you can do. Change your password, replay the tours, sign out.
import { ref } from "vue";
import { useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { signOut as endSession, useMe } from "@/studio/session.js";
import { resetTours } from "@/lib/tour.js";
import { roleName } from "@/lib/format.js";
import { scopeSummary } from "@shared/scopes.js";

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
  try {
    await endSession();
    await router.replace({ name: "sign-in" });
  } catch (err) {
    problem.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PageIntro title="You" lead="Your own sign-in." tour="you" />
  <SectionList data-tour="you-who">
    <li v-if="me.data.value" class="static">
      <b>{{ me.data.value.name }}</b>
      <small>{{ me.data.value.email === "breakglass" ? "Setup account" : me.data.value.email }} · {{ roleName(me.data.value.role) }}</small>
      <small>What you can do: {{ scopeSummary(me.data.value.role, me.data.value.scopes) }}</small>
    </li>
  </SectionList>
  <SectionList data-tour="you-actions">
    <ListRow title="Change your password" icon="key" :to="{ name: 'new-password', query: { change: '' } }" />
    <ListRow title="Replay the tours" icon="play" sub="Home, New form and the form editor walk you through again" @click="replayTours" />
    <ListRow icon="signout" :title="busy ? 'Signing out…' : 'Sign out'" sub="End this session on this device" @click="busy || signOut()" />
  </SectionList>
  <ErrorLine :error="problem" />
</template>
