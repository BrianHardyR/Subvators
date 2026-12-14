<script setup lang="ts">
// Insights: pick a form to open its dashboard. Counts update by themselves as answers come in.
import { computed } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import { plural } from "@/lib/format.js";
import type { FormSummary, FormsList } from "@shared/api/forms.js";

usePage({ title: "Insights" });
const list = useApi<FormsList>(keys.forms, "/api/forms");
const forms = computed(() => list.data.value?.forms ?? []);
const sub = (f: FormSummary): string =>
  f.responses ? `${plural(f.responses, "answer", "answers")} · ${f.complete.toLocaleString()} complete` : "No real answers yet: add made-up test answers from the form's page";
</script>

<template>
  <PageIntro title="Insights" lead="Open a form's dashboard. Tap any chart to filter everything else." tour="insights" />
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading forms…" @retry="list.refetch()">
    <EmptyState v-if="!forms.length" icon="chart" title="No forms yet" body="Insights appear once a form has answers." />
    <SectionList v-else data-tour="insights-list">
      <ListRow
        v-for="f in forms" :key="f.id" :title="f.title" :sub="sub(f)" icon="chart" :tone="f.responses > 0 ? 'forest' : undefined"
        :to="{ name: 'insights-form', params: { form: f.id } }"
      />
    </SectionList>
  </QueryState>
</template>
