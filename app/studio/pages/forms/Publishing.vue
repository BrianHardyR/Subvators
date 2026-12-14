<script setup lang="ts">
// Publishing: putting a version up, closing (now or on a date), reopening, discarding a draft, deleting.
import { computed, ref, watch } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import { useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { ApiError, postJson } from "@/lib/api.js";
import { confirmDialog, promptDialog } from "@/lib/dialog.js";
import { localInput, plural, when } from "@/lib/format.js";
import { queryClient } from "@/lib/query.js";

const router = useRouter();
const can = useCan();
const { list, form, live, missing } = useFormFromRoute();
usePage(() => ({ title: "Publishing", back: form.value ? { to: { name: "form", params: { form: form.value.id } }, label: form.value.title } : { to: { name: "forms" }, label: "Forms" } }));

const closed = computed(() => form.value?.status === "closed");
const state = computed(() => {
  const f = form.value;
  if (!f) return "";
  if (closed.value) return `Closed${f.closedAt ? ` since ${when(f.closedAt)}` : ""}. The link says the survey has closed and enumerator codes no longer sign in. Interviews started on phones before then are still accepted when they arrive.`;
  if (live.value) return `Live: version ${f.published} is taking answers${f.closesAt ? ` until ${when(f.closesAt)}, then it closes by itself.` : "."}`;
  return "Not published yet. Nobody can open it until you publish it.";
});

const busy = ref("");
const problem = ref<unknown>(null);
/** Runs one change at a time; the page updates itself from the forms list afterwards. */
async function act(label: string, job: () => Promise<unknown>): Promise<void> {
  if (busy.value) return;
  busy.value = label;
  problem.value = null;
  try { await job(); await queryClient.invalidateQueries(); } catch (err) { problem.value = err; } finally { busy.value = ""; }
}

async function publish(override = false): Promise<void> {
  const f = form.value;
  if (!f) return;
  try {
    await postJson("/api/forms/publish", { id: f.id, version: f.latest, override });
  } catch (err) {
    // Warnings (409) can be published anyway, once someone has read them.
    if (err instanceof ApiError && err.status === 409 && !override) {
      const warnings = Array.isArray(err.data.warnings) ? err.data.warnings.map(String) : [];
      if (await confirmDialog({ title: "Publish with these warnings?", body: err.message, list: warnings, ok: "Publish anyway" })) return publish(true);
      return;
    }
    throw err;
  }
}

async function discard(): Promise<void> {
  const f = form.value;
  if (!f) return;
  const yes = await confirmDialog({ title: `Discard draft version ${f.latest}?`, body: `The changes in this draft of “${f.title}” are thrown away. The live version ${f.published ?? ""} stays as it is.`, ok: "Discard draft", danger: true });
  if (yes) await act("discard", () => postJson("/api/forms/delete", { id: f.id, version: f.latest }));
}
async function closeNow(): Promise<void> {
  const f = form.value;
  if (!f) return;
  const yes = await confirmDialog({
    title: `Close “${f.title}” now?`,
    list: ["People with the link see that the survey has closed.", "Enumerator codes stop signing in.", "Interviews already started on phones are still accepted when they arrive."],
    note: "You can reopen it at any time.", ok: "Close the survey",
  });
  if (yes) await act("close", () => postJson("/api/forms/close", { id: f.id }));
}
const reopen = (): Promise<void> => act("reopen", () => postJson("/api/forms/close", { id: form.value?.id, open: true }));

// Closing on a date, in this device's time.
const closesAt = ref("");
watch(() => form.value?.closesAt, (v) => { closesAt.value = v ? localInput(v) : ""; }, { immediate: true });
const minDate = localInput(new Date(Date.now() + 60_000).toISOString());
async function setClosing(): Promise<void> {
  if (!closesAt.value) { problem.value = new Error("Choose the date and time it should close."); return; }
  await act("date", () => postJson("/api/forms/close", { id: form.value?.id, closesAt: new Date(closesAt.value).toISOString() }));
}
const clearClosing = (): Promise<void> => act("clear", () => postJson("/api/forms/close", { id: form.value?.id, closesAt: null }));

// Deleting: forms without real answers go straight away; with real answers, an admin deletes a closed form.
async function remove(): Promise<void> {
  const f = form.value;
  if (!f) return;
  let body: Record<string, string>;
  if (!f.responses) {
    if (!(await confirmDialog({ title: `Delete “${f.title}”?`, body: "Its versions, enumerator codes and test answers are removed. This can't be undone.", ok: "Delete form", danger: true }))) return;
    body = { id: f.id };
  } else {
    const typed = await promptDialog({
      title: `Delete “${f.title}” and its answers?`,
      body: `This permanently deletes the form, its ${plural(f.responses, "real answer", "real answers")}, enumerator codes, and anything worked out from them (search, AI summaries). It can't be undone.\n\nIf the answers might be needed, download a backup first (Team › Your data).`,
      fields: [{ label: `Type the form's link name to confirm: ${f.id}`, placeholder: f.id }],
      match: f.id, ok: "Delete for good", danger: true,
    });
    if (!typed) return;
    body = { id: f.id, confirm: typed[0] ?? "" };
  }
  await act("delete", async () => { await postJson("/api/forms/delete", body); await router.replace({ name: "forms" }); });
}
// A form with real answers is deleted only by an admin (the "team" scope); members don't see Delete for it.
const admin = computed(() => can("team"));
const canDelete = computed(() => !form.value?.responses || (closed.value && admin.value));
const showDelete = computed(() => !form.value?.responses || admin.value);
</script>

<template>
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading the form…" @retry="list.refetch()">
    <EmptyState v-if="missing" icon="forms" title="This form wasn't found" body="It may have been deleted." />
    <template v-else-if="form">
      <PageIntro title="Publishing" lead="Put a version up for answers, close it now or on a date, and delete the form." tour="publishing" />

      <section class="panel" data-tour="pub-status">
        <h2>Status</h2>
        <p class="status-line">{{ state }}</p>
        <div class="actions-row">
        <button v-if="form.published !== form.latest" class="button" type="button" :disabled="!!busy" @click="act('publish', () => publish())">
          {{ busy === "publish" ? "Publishing…" : `Publish version ${form.latest}` }}
        </button>
        <button v-if="form.published && form.latest > form.published" class="button outline" type="button" :disabled="!!busy" @click="discard">
          {{ busy === "discard" ? "Discarding…" : `Discard draft version ${form.latest}` }}
        </button>
        <button v-if="live" class="button outline" type="button" :disabled="!!busy" @click="closeNow">{{ busy === "close" ? "Closing…" : "Close it now" }}</button>
        <button v-if="closed" class="button" type="button" :disabled="!!busy" @click="reopen">{{ busy === "reopen" ? "Reopening…" : "Reopen it" }}</button>
        </div>
      </section>

      <section v-if="!closed" class="panel" data-tour="pub-closing">
        <h2>Closing date</h2>
        <form class="closeat" novalidate @submit.prevent="setClosing">
          <label for="closes-at">{{ form.closesAt ? "Closes automatically on" : "Close automatically on a date" }}</label>
          <input id="closes-at" v-model="closesAt" type="datetime-local" :min="minDate">
          <div class="actions-row">
            <button class="button" type="submit" :disabled="!!busy">{{ busy === "date" ? "Saving…" : form.closesAt ? "Change" : "Set closing date" }}</button>
            <button v-if="form.closesAt" class="link" type="button" :disabled="!!busy" @click="clearClosing">{{ busy === "clear" ? "Removing…" : "Remove the closing date" }}</button>
          </div>
        </form>
        <p class="hint">Times are in this device's time zone.<template v-if="!form.published"> The date applies once the form is published.</template></p>
      </section>

      <ErrorLine :error="problem" />

      <section v-if="showDelete" class="panel danger-zone">
        <h2>Delete</h2>
        <template v-if="canDelete">
          <p class="hint">{{ form.responses ? `Deletes the form and its ${plural(form.responses, "answer", "answers")} for good.` : "Removes the form, its versions, enumerator codes and test answers." }}</p>
          <button class="button danger" type="button" :disabled="!!busy" @click="remove">
            {{ busy === "delete" ? "Deleting…" : form.responses ? `Delete form and its ${plural(form.responses, "answer", "answers")}` : "Delete form" }}
          </button>
        </template>
        <p v-else class="hint">To delete this form and its answers, close it first.</p>
      </section>
    </template>
  </QueryState>
</template>

<style scoped>
.status-line { margin: 0 0 var(--stack); }
.closeat { display: grid; gap: 8px; }
.closeat input { font: 16px var(--sans); padding: 10px 12px; border: 1px solid var(--ink); border-radius: var(--radius); background: var(--white); color: var(--ink); max-width: 100%; }
.closeat .button { margin: 0; }
.danger-zone .button { margin-top: 4px; }
</style>
