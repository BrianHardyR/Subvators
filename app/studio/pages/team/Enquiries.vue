<script setup lang="ts">
// Enquiries: messages sent with the website's contact form, newest first (the "enquiries" scope). Filters by
// stage, kind and owner, and a search by name or organisation, are kept in the address, so Home can link to
// "new" and the back button returns to the same view. New messages appear by themselves (live updates).
import { saveFile } from "@/lib/save-file.js";
import EmptyState from "@/studio/components/EmptyState.vue";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { keys, useApi } from "@/lib/query.js";
import { getFile } from "@/lib/api.js";
import { ago, plural } from "@/lib/format.js";
import { STAGES, stageLabel, type Stage } from "@shared/enquiries.js";
import type { EnquiriesList, EnquirySummary } from "@shared/api/enquiries.js";

usePage({ title: "Enquiries", back: { to: { name: "team" }, label: "Team" }, action: { label: "Dashboard", to: { name: "enquiries-dashboard" } } });
const route = useRoute();
const router = useRouter();
const can = useCan();

const one = (v: unknown): string => (typeof v === "string" ? v : "");
const stage = computed(() => one(route.query.stage));
const type = computed(() => one(route.query.type));
const owner = computed(() => one(route.query.owner));
const q = computed(() => one(route.query.q));
const params = computed(() => new URLSearchParams(Object.entries({ stage: stage.value, type: type.value, owner: owner.value, q: q.value }).filter(([, v]) => v)).toString());
const list = useApi<EnquiriesList>(() => [...keys.enquiries, "list", params.value], () => `/api/enquiries${params.value ? "?" + params.value : ""}`);

function setFilter(change: LocationQueryRaw): void {
  const next = { ...route.query, ...change };
  for (const k of Object.keys(next)) if (!next[k]) delete next[k];
  void router.replace({ query: next });
}
// The search box sends its words a moment after typing stops.
const typed = ref(q.value);
watch(q, (v) => { if (v !== typed.value.trim()) typed.value = v; });
let timer: ReturnType<typeof setTimeout> | undefined;
watch(typed, (v) => { clearTimeout(timer); timer = setTimeout(() => setFilter({ q: v.trim() || undefined }), 300); });

const counts = computed(() => list.data.value?.counts);
const stagePills = computed(() => [{ id: "", label: "All", n: counts.value?.all }, ...STAGES.map((s) => ({ id: s.id as string, label: s.label, n: counts.value?.[s.id] }))]);
const types = computed(() => list.data.value?.types ?? []);
const owners = computed(() => list.data.value?.owners ?? []);
const typeName = (e: EnquirySummary): string => e.typeLabel || "No kind given";
const sub = (e: EnquirySummary): string => [e.organisation, typeName(e), ago(e.created), stageLabel(e.stage)].filter(Boolean).join(" · ");
const empty = computed(() => {
  if (q.value || type.value || owner.value) return { title: "No enquiries match these filters", body: "Clear a filter to see more." };
  if (stage.value) return { title: `No enquiries are ${stageLabel(stage.value as Stage).toLowerCase()}` };
  return { title: "No enquiries yet", body: "Messages sent with the website's contact form arrive here." };
});

const downloading = ref(false);
const failure = ref<unknown>(null);
async function download(): Promise<void> {
  downloading.value = true;
  failure.value = null;
  try {
    const { blob, name } = await getFile("/api/enquiries/export", "enquiries.csv");
    saveFile(blob, name);
  } catch (e) {
    failure.value = e;
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <PageIntro title="Enquiries" lead="Messages people send with the website's contact form. New ones arrive here by themselves." tour="enquiries" />
  <div class="filters" data-tour="enq-filters">
    <div class="pills" role="group" aria-label="Stage">
      <button v-for="s in stagePills" :key="s.id" type="button" :aria-pressed="stage === s.id" @click="setFilter({ stage: s.id || undefined })">
        {{ s.label }}<span v-if="s.n !== undefined" class="n">{{ s.n }}</span>
      </button>
    </div>
    <div v-if="types.length" class="pills" role="group" aria-label="Kind of enquiry">
      <button type="button" :aria-pressed="!type" @click="setFilter({ type: undefined })">Every kind</button>
      <button v-for="t in types" :key="t.id" type="button" :aria-pressed="type === t.id" @click="setFilter({ type: t.id })">{{ t.label }}</button>
    </div>
    <div class="searchrow">
      <div class="field">
        <label for="enq-q">Search by name or organisation</label>
        <input id="enq-q" v-model="typed" type="search" autocomplete="off" enterkeyhint="search">
      </div>
      <div class="field">
        <label for="enq-owner">Owner</label>
        <select id="enq-owner" :value="owner" @change="setFilter({ owner: ($event.target as HTMLSelectElement).value || undefined })">
          <option value="">Anyone</option>
          <option value="me">Me</option>
          <option value="none">Nobody yet</option>
          <option v-for="o in owners" :key="o.email" :value="o.email">{{ o.name }}</option>
        </select>
      </div>
    </div>
  </div>
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading enquiries…" @retry="list.refetch()">
    <template v-if="list.data.value">
      <SectionList v-if="list.data.value.enquiries.length" data-tour="enq-list">
        <ListRow
          v-for="e in list.data.value.enquiries" :key="e.id"
          :title="e.name" icon="mail" :tone="e.unread ? 'gold' : undefined" :sub="sub(e)" :dot="e.unread ? 'Not opened yet' : undefined"
          :to="{ name: 'enquiry', params: { id: e.id } }"
        />
      </SectionList>
      <EmptyState v-else icon="mail" :title="empty.title" :body="empty.body" />
      <p v-if="list.data.value.more" class="hint">Showing the newest {{ plural(list.data.value.enquiries.length, "enquiry", "enquiries") }}. Use the filters to find older ones.</p>
    </template>
  </QueryState>
  <SectionList heading="More" data-tour="enq-more">
    <ListRow title="Enquiries dashboard" icon="chart" sub="Where enquiries come from, what they turn into, how fast the team replies" :to="{ name: 'enquiries-dashboard' }" />
    <ListRow v-if="can('enquiries.manage')" icon="download" :title="downloading ? 'Preparing the download…' : 'Download all (CSV)'" sub="Every enquiry as a spreadsheet, for your records" @click="download" />
  </SectionList>
  <ErrorLine :error="failure" />
</template>

<style scoped>
.filters { display: grid; gap: var(--stack); }
.pills .n { font-variant-numeric: tabular-nums; opacity: .75; margin-left: 2px; }
.searchrow { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 10px; }
.searchrow .field { display: grid; gap: 4px; margin: 0; }
.searchrow input[type=search] { box-sizing: border-box; width: 100%; min-height: 48px; padding: 10px 12px; border: 1px solid var(--ink); border-radius: var(--radius); background: var(--white); color: var(--ink); font: 16px var(--sans); }
@media (max-width: 560px) { .searchrow { grid-template-columns: minmax(0, 1fr); } }
</style>
