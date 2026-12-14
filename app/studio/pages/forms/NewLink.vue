<script setup lang="ts">
// Making a tracked link: named after where it will be shared. Opens the new link's page.
import { ref } from "vue";
import { useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { postJson } from "@/lib/api.js";
import { queryClient } from "@/lib/query.js";
import type { LinkMade } from "@shared/api/forms.js";

const router = useRouter();
const { id } = useFormFromRoute();
usePage(() => ({ title: "New link", back: { to: { name: "form-links", params: { form: id.value } }, label: "Links" } }));
const name = ref("");
const busy = ref(false);
const problem = ref<unknown>(null);

async function make(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  try {
    const r = await postJson<LinkMade>("/api/forms/links", { form: id.value, name: name.value });
    await queryClient.invalidateQueries();
    await router.replace({ name: "form-link", params: { form: id.value, link: r.link.id } });
  } catch (err) {
    problem.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PageIntro title="New link" lead="Name it after where you'll share it. Answers through it count under that name." tour="new-link" />
  <form class="panel addform" data-tour="new-link" novalidate @submit.prevent="make">
    <h2>The link</h2>
    <label for="link-name">Where you'll share it</label>
    <input id="link-name" v-model="name" type="text" autocomplete="off" maxlength="80" placeholder="e.g. WhatsApp: Bidibidi leaders">
    <ErrorLine :error="problem" />
    <button class="button" type="submit" :disabled="busy">{{ busy ? "Making…" : "Make link" }}</button>
  </form>
</template>
