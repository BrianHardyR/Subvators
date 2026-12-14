<script setup lang="ts">
// Connections: is the database saving forms and answers, and is AI help switched on.
import { computed, onMounted, ref } from "vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import SectionList from "@/studio/components/SectionList.vue";
import CheckRow from "@/studio/components/team/CheckRow.vue";
import { usePage } from "@/studio/page.js";
import { getAnyStatus, getJson } from "@/lib/api.js";
import type { HealthReply } from "@shared/api/health.js";
import type { AiStatusReply } from "@shared/api/ai.js";

type State = "ok" | "bad" | "wait";
type Check = { value: string; state: State; detail?: string; notes?: string[] };

usePage({ title: "Connections", back: { to: { name: "team" }, label: "Team" }, action: { label: "Check again", run: () => check() } });
const db = ref<Check>({ value: "Checking…", state: "wait" });
const ai = ref<Check>({ value: "Checking…", state: "wait" });
const checking = ref(false);

function readHealth(h: HealthReply): Check {
  if (h.database !== "reachable") {
    // Only a working database can say who is signed in, so the reasons are in the website's logs.
    return { value: "Not working", state: "bad", detail: "The database can't be used right now. The reason is in the website's logs in Vercel.", notes: ["Forms and answers can't be saved right now. Tell the website manager."] };
  }
  const tech = [
    `Database ${h.databaseId}${h.pinned ? ", pinned" : ", not pinned"}.`,
    `Regions: database ${h.regions.database}, website ${h.regions.functions}.`,
    `Schema ${h.schema} of ${h.expected}.`,
    ...h.problems,
    ...h.warnings,
  ].join(" ");
  if (h.problems.length || !h.ok) return { value: "Not working", state: "bad", detail: tech, notes: h.problems };
  if (h.warnings.length || !h.pinned) {
    const notes = [...h.warnings];
    if (!h.pinned) notes.unshift("The database isn't pinned yet, so an update can start with an empty one. Download a backup under Your data.");
    return { value: "Needs attention", state: "bad", detail: tech, notes };
  }
  return { value: "Working", state: "ok", detail: tech };
}

async function check(): Promise<void> {
  if (checking.value) return;
  checking.value = true;
  db.value = { value: "Checking…", state: "wait" };
  ai.value = { value: "Checking…", state: "wait" };
  if (!navigator.onLine) {
    db.value = ai.value = { value: "Can't check while offline", state: "bad" };
    checking.value = false;
    return;
  }
  await Promise.all([
    // /api/health answers 503 with the same body when something is wrong, so read the body either way.
    getAnyStatus<HealthReply>("/api/health")
      .then((h) => { db.value = h ? readHealth(h) : { value: "Not working", state: "bad", detail: "The website didn't answer." }; }),
    getJson<AiStatusReply>("/api/ai/status")
      .then((s) => { ai.value = s.ok ? { value: "Working", state: "ok", detail: `${s.name} (${s.model})` } : { value: "Not set up", state: "bad", detail: s.reason }; })
      .catch((e: unknown) => { ai.value = { value: "Not working", state: "bad", detail: e instanceof Error ? e.message : String(e) }; }),
  ]);
  checking.value = false;
}
onMounted(check);
const notes = computed(() => db.value.notes ?? []);
</script>

<template>
  <PageIntro title="Connections" lead="Whether Studio can save forms and answers, and whether AI help is switched on." tour="connections" />
  <SectionList data-tour="checks">
    <CheckRow label="Saving answers and forms" :value="db.value" :state="db.state" :detail="db.detail" />
    <CheckRow label="AI help (drafting, translation, summaries)" :value="ai.value" :state="ai.state" :detail="ai.detail" />
  </SectionList>
  <div v-if="notes.length" class="panel notice">
    <p v-for="(n, i) in notes" :key="i">{{ n }}</p>
  </div>
  <p class="hint">Search over answers works whenever saving works; it has no separate check here.</p>
</template>

<style scoped>
.notice p { margin: 0; }
.notice p + p { margin-top: 8px; }
</style>
