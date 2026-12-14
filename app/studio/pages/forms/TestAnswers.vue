<script setup lang="ts">
// Made-up answers to try Insights before real ones arrive, and removing them again.
import { ref } from "vue";
import type { SampleAnswersCleared, SampleAnswersReply } from "@shared/api/insights.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog } from "@/lib/dialog.js";
import { plural } from "@/lib/format.js";
import { keys, queryClient } from "@/lib/query.js";
import { useRouter } from "vue-router";
import { useCan } from "@/studio/session.js";

const { id, form } = useFormFromRoute();
usePage(() => ({ title: "Test answers", back: { to: { name: "form", params: { form: id.value } }, label: form.value?.title ?? "Form" } }));

const router = useRouter();
const can = useCan();
const busy = ref("");
const problem = ref<unknown>(null);
const done = ref("");
async function add(): Promise<void> {
  busy.value = "add";
  problem.value = null;
  try {
    const r = await postJson<SampleAnswersReply>("/api/forms/sample-answers", { id: id.value, count: 300 });
    await queryClient.invalidateQueries({ queryKey: keys.insights(id.value) });
    // Without the results scope there is no dashboard to open: say what was added instead.
    if (!can("results")) { done.value = `Added ${plural(r.added, "test answer", "test answers")}. People who can see results find them in Insights.`; busy.value = ""; return; }
    await router.push({ name: "insights-form", params: { form: id.value }, query: { test: "1", version: String(r.version) } });
  } catch (err) { problem.value = err; busy.value = ""; }
}
async function clear(): Promise<void> {
  if (!(await confirmDialog({ title: "Remove all test answers?", body: "Real answers stay. Only the made-up test answers go.", ok: "Remove test answers", danger: true }))) return;
  busy.value = "clear";
  problem.value = null;
  done.value = "";
  try {
    const r = await postJson<SampleAnswersCleared>("/api/forms/sample-answers", { id: id.value, clear: true });
    done.value = r.removed ? `Removed ${plural(r.removed, "test answer", "test answers")}.` : "There were no test answers.";
    await queryClient.invalidateQueries();
  } catch (err) { problem.value = err; } finally { busy.value = "" }
}
</script>

<template>
  <PageIntro title="Test answers" lead="See how Insights will look before real answers come in. Test answers are made up, marked as tests, and kept apart from real ones." tour="test-answers" />
  <div class="actions-row">
    <button class="button" type="button" data-tour="test-add" :disabled="Boolean(busy)" @click="add">{{ busy === "add" ? "Adding…" : "Add 300 test answers" }}</button>
    <button class="button outline danger" type="button" data-tour="test-remove" :disabled="Boolean(busy)" @click="clear">{{ busy === "clear" ? "Removing…" : "Remove all test answers" }}</button>
  </div>
  <p v-if="done" class="hint" role="status">{{ done }}</p>
  <ErrorLine :error="problem" />
  <p class="hint">Test answers follow the latest version of the form, including a draft that isn't published yet.</p>
</template>
