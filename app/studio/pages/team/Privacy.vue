<script setup lang="ts">
// Privacy notice: who is responsible for the answers, how to reach them, and how long answers are kept.
// Every form shows it before the first question. Shortening how long answers are kept can delete answers, so it asks first.
import { computed, reactive, ref, watch } from "vue";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { ApiError } from "@/lib/api.js";
import { alertDialog, confirmDialog } from "@/lib/dialog.js";
import { plural, when } from "@/lib/format.js";
import { privacyNotice, retentionWords } from "@shared/privacy-notice.js";
import type { PrivacyReply, PrivacySaved, PrivacySettings } from "@shared/api/team.js";

const reply = useApi<PrivacyReply>(keys.privacy, "/api/team/privacy");
const save = useSend<PrivacySaved, { privacy: PrivacySettings; confirmDelete: boolean }>("/api/team/privacy");
const form = reactive({ controller: "", contact: "", retention: "", notice: "" });
const failure = ref<unknown>(null);

watch(() => reply.data.value?.privacy, (p) => {
  if (!p) return;
  form.controller = p.controller;
  form.contact = p.contact;
  form.retention = p.retentionMonths ? String(p.retentionMonths) : "";
  form.notice = p.notice;
}, { immediate: true });

const settings = computed<PrivacySettings>(() => ({
  controller: form.controller.trim(),
  contact: form.contact.trim(),
  retentionMonths: form.retention ? Number(form.retention) : null,
  notice: form.notice.trim(),
}));
const preview = computed(() => privacyNotice(settings.value, "en"));
const hint = computed(() => {
  if (!settings.value.retentionMonths) return "Answers stay until someone on the team deletes them or the form.";
  const run = reply.data.value?.lastRun;
  const last = run ? ` Last run ${when(run.at)}: ${plural(run.deleted, "answer", "answers")} deleted.` : "";
  return `Answers older than this, real and test, are deleted automatically once a day, with their search entries and AI theme groupings.${last}`;
});

async function submit(confirmDelete = false): Promise<void> {
  failure.value = null;
  try {
    const saved = await save.mutateAsync({ privacy: settings.value, confirmDelete });
    await alertDialog({ title: "Privacy notice saved", body: saved.privacy.controller ? "Forms now show the notice." : "Forms show no notice until someone responsible is named.", note: saved.deleted ? `${plural(saved.deleted, "older answer was", "older answers were")} deleted.` : undefined });
  } catch (e) {
    const data = e instanceof ApiError ? (e.data as { needsConfirm?: boolean; wouldDelete?: number } | null) : null;
    if (data?.needsConfirm && !confirmDelete) {
      const n = data.wouldDelete ?? 0;
      const months = settings.value.retentionMonths ?? 0;
      const sure = await confirmDialog({
        title: `Delete ${plural(n, "answer", "answers")} now?`,
        body: `Keeping answers for ${retentionWords(months, "en")} means these older answers are deleted as soon as you save:`,
        list: [`${plural(n, "answer", "answers")} received more than ${retentionWords(months, "en")} ago, real and test`, "their search entries and AI theme groupings"],
        note: "This can't be undone. Download a full backup first (under Your data) if the answers might be needed.",
        ok: "Delete and save",
        danger: true,
      });
      if (sure) await submit(true);
      return;
    }
    failure.value = e;
  }
}
usePage(() => ({ title: "Privacy notice", back: { to: { name: "team" }, label: "Team" }, action: { label: "Save", run: () => submit(), busy: save.isPending.value } }));
</script>

<template>
  <PageIntro title="Privacy notice" lead="Every form shows this before the first question, so respondents know who holds their answers and how to ask about them." guide="privacy" />
  <QueryState :loading="reply.isPending.value" :error="reply.error.value" label="Loading the privacy notice…" @retry="reply.refetch()">
    <form class="privacy" novalidate @submit.prevent="submit()">
      <div class="panel fields">
        <div>
          <label for="pv-controller">Who is responsible for the answers</label>
          <input id="pv-controller" v-model="form.controller" type="text" maxlength="200" autocomplete="organization">
          <p class="hint">The organisation (the data controller), for example Subvators Hub.</p>
        </div>
        <div>
          <label for="pv-contact">Contact for privacy requests</label>
          <input id="pv-contact" v-model="form.contact" type="text" maxlength="200">
          <p class="hint">An email address, phone number or postal address.</p>
        </div>
        <div>
          <label for="pv-keep">Keep answers for</label>
          <select id="pv-keep" v-model="form.retention">
            <option value="">Until the team deletes them</option>
            <option v-for="m in reply.data.value?.choices ?? []" :key="m" :value="String(m)">{{ retentionWords(m, "en") }}</option>
          </select>
          <p class="hint">{{ hint }}</p>
        </div>
        <div>
          <label for="pv-notice">Anything else respondents should know (optional)</label>
          <textarea id="pv-notice" v-model="form.notice" rows="3" maxlength="1000" />
        </div>
      </div>
      <section class="preview" aria-label="What respondents see">
        <h2>What respondents see</h2>
        <div v-if="preview" class="panel">
          <p><b>{{ preview.summary }}</b></p>
          <details open>
            <summary>{{ preview.more }}</summary>
            <p v-for="(p, i) in preview.paragraphs" :key="i">{{ p }}</p>
          </details>
        </div>
        <p v-else class="hint">Forms show no notice until you name who is responsible for the answers.</p>
      </section>
      <ErrorLine :error="failure" />
      <button class="button" type="submit" :disabled="save.isPending.value">{{ save.isPending.value ? "Saving…" : "Save" }}</button>
    </form>
  </QueryState>
</template>

<style scoped>
.privacy { display: grid; gap: 16px; }
.fields { display: grid; gap: 16px; }
.fields > div { display: grid; gap: 6px; }
.fields .hint { margin: 0; }
.preview h2 { font-size: 15px; margin: 0 0 8px; color: var(--muted); font-weight: 600; }
.preview .panel { display: grid; gap: 8px; }
.preview .panel p { margin: 0; overflow-wrap: anywhere; }
.preview details { display: grid; gap: 8px; }
.preview .panel details p + p, .preview .panel summary + p { margin-top: 8px; }
.preview summary { cursor: pointer; color: var(--muted); }
.privacy > .button { margin: 0; justify-self: start; }
</style>
