<script setup lang="ts">
// All the team's forms, newest change first, with a filter by status. Each opens the form's page.
import { computed, ref } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import { ago, plural, statusOf, MODE_NAMES } from "@/lib/format.js";
import type { FormsList, FormSummary } from "@shared/api/forms.js";

usePage({ title: "Forms", action: { label: "New form", to: { name: "form-new" } } });
const list = useApi<FormsList>(keys.forms, "/api/forms");

type Filter = "all" | "live" | "draft" | "closed";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "live", label: "Live" }, { id: "draft", label: "Drafts" }, { id: "closed", label: "Closed" },
];
const filter = ref<Filter>("all");
const matches = (f: FormSummary): boolean =>
  filter.value === "all" ? true
  : filter.value === "closed" ? f.status === "closed"
  : filter.value === "live" ? Boolean(f.published) && f.status !== "closed"
  : !f.published && f.status !== "closed";
const shown = computed(() => (list.data.value?.forms ?? []).filter(matches));
const sub = (f: FormSummary): string =>
  [statusOf(f).text, MODE_NAMES[f.mode], plural(f.responses, "answer", "answers"), f.updated ? ago(f.updated) : ""].filter(Boolean).join(" · ");
const EMPTY: Record<Filter, { title: string; body?: string }> = { all: { title: "No forms yet", body: "Choose New form to make one." }, live: { title: "No live forms" }, draft: { title: "No drafts" }, closed: { title: "No closed forms" } };
</script>

<template>
  <PageIntro title="Forms" lead="Every survey your team has made." tour="forms" />
  <div class="pills" role="group" aria-label="Show" data-tour="forms-filter">
    <button v-for="f in FILTERS" :key="f.id" type="button" :aria-pressed="filter === f.id" @click="filter = f.id">{{ f.label }}</button>
  </div>
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading forms…" @retry="list.refetch()">
    <SectionList v-if="shown.length" data-tour="forms-list">
      <ListRow v-for="f in shown" :key="f.id" :title="f.title" :sub="sub(f)" :icon="f.mode === 'self' ? 'forms' : 'team'" :tone="statusOf(f).live ? 'forest' : undefined" :to="{ name: 'form', params: { form: f.id } }" />
    </SectionList>
    <EmptyState v-else icon="forms" :title="EMPTY[filter].title" :body="EMPTY[filter].body" />
  </QueryState>
</template>
