<script setup lang="ts">
// A form's page: its status and answers, the quick actions, and its sections, each on its own page.
import { computed, ref } from "vue";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import Icon from "@/studio/components/Icon.vue";
import ListRow from "@/studio/components/ListRow.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { enumeratorsAnswer, respondentsAnswer, shareForm, useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { ago, plural, statusOf, when, MODE_NAMES } from "@/lib/format.js";

const { id, list, form, live, missing } = useFormFromRoute();
const can = useCan();
usePage(() => ({ title: form.value?.title ?? "Form", back: { to: { name: "forms" }, label: "Forms" } }));

const status = computed(() => (form.value ? statusOf(form.value) : null));
const enc = computed(() => encodeURIComponent(id.value));
const sharing = ref(false);
const problem = ref<unknown>(null);
async function share(): Promise<void> {
  if (!form.value || sharing.value) return;
  sharing.value = true;
  problem.value = null;
  try { await shareForm(form.value); } catch (err) { problem.value = err; } finally { sharing.value = false; }
}

const publishingLine = computed(() => {
  const f = form.value;
  if (!f) return "";
  if (f.status === "closed") return `Closed${f.closedAt ? ` since ${when(f.closedAt)}` : ""}`;
  if (!f.published) return `Not published · draft version ${f.latest}`;
  const draft = f.latest > f.published ? ` · draft version ${f.latest} not published` : "";
  return `Version ${f.published} live${f.closesAt ? ` · closes ${when(f.closesAt)}` : ""}${draft}`;
});
</script>

<template>
  <QueryState :loading="list.isPending.value" :error="list.error.value" label="Loading the form…" @retry="list.refetch()">
    <p v-if="missing" class="hint empty">This form wasn't found. It may have been deleted.</p>
    <template v-else-if="form && status">
      <header class="fhead">
        <span class="badge" :class="{ live: status.live }">{{ status.text }}</span>
        <h1>{{ form.title }}</h1>
        <p class="hint">
          {{ MODE_NAMES[form.mode] }} · {{ plural(form.responses, "answer", "answers") }} ({{ form.complete.toLocaleString() }} complete)<template v-if="form.updated"> · updated {{ ago(form.updated) }}</template>
        </p>
      </header>

      <!-- Quick actions: the phone form opens in a new tab; sections below each open their own page. -->
      <div class="actions-row">
        <button v-if="live" class="button small" type="button" :disabled="sharing" @click="share">
          <Icon name="share" />{{ sharing ? "Getting your link…" : "Share" }}
        </button>
        <a class="button small outline" :href="`/s/${enc}?preview=${form.latest}`" target="_blank" rel="noopener">
          <Icon name="phone" />Test on this phone
        </a>
        <a v-if="live" class="button small outline" :href="`/s/${enc}`" target="_blank" rel="noopener">
          <Icon name="open" />Open live form
        </a>
      </div>
      <ErrorLine :error="problem" />

      <SectionList>
        <ListRow title="Edit form" :sub="`Version ${form.latest} · questions, languages and who answers`" :to="{ name: 'form-edit', params: { form: form.id } }" />
        <ListRow title="Publishing" :sub="publishingLine" :to="{ name: 'form-publishing', params: { form: form.id } }" />
        <ListRow v-if="respondentsAnswer(form) && form.published" title="Links" sub="A link for each place you share it, with opens and answers" :to="{ name: 'form-links', params: { form: form.id } }" />
        <ListRow v-if="enumeratorsAnswer(form)" title="Enumerators" sub="Who collects answers for it" :to="{ name: 'form-enumerators', params: { form: form.id } }" />
        <ListRow title="Test answers" sub="Made-up answers to try the dashboard, kept apart from real ones" :to="{ name: 'form-test', params: { form: form.id } }" />
        <ListRow v-if="can('results')" title="Insights" sub="Dashboard, analysis and downloads" :to="{ name: 'insights-form', params: { form: form.id } }" />
      </SectionList>
    </template>
  </QueryState>
</template>
