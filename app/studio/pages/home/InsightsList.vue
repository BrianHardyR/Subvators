<script setup lang="ts">
// Insights: pick a form to open its dashboard. Counts update by themselves as answers come in.
import { computed } from "vue";
import Icon from "@/studio/components/Icon.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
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
  <PageIntro title="Insights" lead="Open a form's dashboard. Tap any chart to filter everything else." guide="dashboard" />
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading forms…" @retry="list.refetch()">
    <p v-if="!forms.length" class="hint empty">No forms yet. Insights appear once a form has answers.</p>
    <ul v-else class="cards">
      <li v-for="f in forms" :key="f.id">
        <RouterLink class="row-card" :to="{ name: 'insights-form', params: { form: f.id } }">
          <span class="ic" :class="{ forest: f.responses > 0 }"><Icon name="chart" /></span>
          <span class="txt"><strong>{{ f.title }}</strong><span>{{ sub(f) }}</span></span>
          <Icon name="chevron" />
        </RouterLink>
      </li>
    </ul>
  </QueryState>
</template>
