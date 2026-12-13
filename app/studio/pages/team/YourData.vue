<script setup lang="ts">
// Your data: what is stored, and a full backup to keep somewhere private.
import { computed, ref } from "vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import CheckRow from "@/studio/components/team/CheckRow.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import { alertDialog } from "@/lib/dialog.js";
import { ago, when } from "@/lib/format.js";
import type { BackupSummary } from "@shared/api/team-members.js";
import type { HealthReply } from "@shared/api/health.js";

usePage({ title: "Your data", back: { to: { name: "team" }, label: "Team" } });
const summary = useApi<BackupSummary>(keys.backup, "/api/team/backup");
const pinned = ref<boolean | null>(null);
// /api/health answers 503 with a body when something is wrong, so read it with fetch rather than the query helper.
fetch("/api/health", { credentials: "same-origin", cache: "no-store" })
  .then(async (r) => { const h = (await r.json()) as HealthReply; pinned.value = h.database === "reachable" ? h.pinned : null; })
  .catch(() => { pinned.value = null; });

const busy = ref(false);
const rows = computed(() => {
  const s = summary.data.value;
  if (!s) return [];
  return [
    { label: "Forms", value: s.forms.toLocaleString() },
    { label: "Real answers", value: s.answers.toLocaleString() },
    { label: "Test answers", value: s.testAnswers.toLocaleString() },
    { label: "Latest answer received", value: s.lastAnswer ? ago(s.lastAnswer) : "None yet" },
    { label: "Kept since", value: s.since ? when(s.since) : s.firstAnswer ? when(s.firstAnswer) : "Not known" },
  ];
});

async function download(): Promise<void> {
  busy.value = true;
  try {
    const r = await fetch("/api/team/backup?download=1", { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) {
      const body = (await r.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `The website answered ${r.status}.`);
    }
    const name = /filename="?([^";]+)"?/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "subvators-backup.json";
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (e) {
    await alertDialog({ title: "The backup wasn't made", body: e instanceof Error ? e.message : String(e) });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PageIntro title="Your data" lead="Forms and answers are kept in the database, not in the website, so updating the website never removes them." guide="backup" />
  <div v-if="pinned === false" class="panel notice warn" role="status">
    <p>The database isn't pinned yet, so an update can start with an empty one. Download a backup now, and ask the website manager to pin the database.</p>
  </div>
  <QueryState :loading="summary.isPending.value" :error="summary.error.value" label="Counting what is stored…" :rows="5" @retry="summary.refetch()">
    <SectionList heading="Stored now">
      <CheckRow v-for="r in rows" :key="r.label" :label="r.label" :value="r.value" />
    </SectionList>
  </QueryState>
  <section class="panel backup">
    <h2>Download a full backup</h2>
    <p>A copy of every form and answer in one file (no passwords). Keep it somewhere private: it holds people's answers.</p>
    <button class="button" type="button" :disabled="busy" @click="download">{{ busy ? "Preparing the backup…" : "Download a full backup" }}</button>
  </section>
</template>

<style scoped>
.warn p { margin: 0; }
.backup { display: grid; gap: 8px; }
.backup h2, .backup p { margin: 0; }
.backup .button { margin: 4px 0 0; justify-self: start; }
</style>
