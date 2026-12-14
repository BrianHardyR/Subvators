<script setup lang="ts">
// Who interviews for this form: each assignment, its numbers, and stopping or restarting it.
import { computed, ref } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import type { FormEnumerator, FormEnumerators } from "@shared/api/forms.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog } from "@/lib/dialog.js";
import { ago, plural } from "@/lib/format.js";
import { keys, queryClient, useApi } from "@/lib/query.js";

const { id, form } = useFormFromRoute();
const can = useCan();
const q = useApi<FormEnumerators>(() => keys.formEnumerators(id.value), () => `/api/forms/enumerators?form=${encodeURIComponent(id.value)}`, { enabled: computed(() => Boolean(id.value)) });
usePage(() => ({
  title: "Enumerators",
  back: { to: { name: "form", params: { form: id.value } }, label: form.value?.title ?? "Form" },
  action: { label: "Assign", to: { name: "form-assign", params: { form: id.value } } },
}));
const rows = computed(() => q.data.value?.enumerators ?? []);

function line(e: FormEnumerator): string {
  const bits = [plural(e.responses, "answer sent", "answers sent")];
  if (e.lastSent) bits.push(`last ${ago(e.lastSent)}`);
  if (!e.person) bits.push("form-only code");
  return bits.join(" · ");
}
function state(e: FormEnumerator): string {
  if (e.person && !e.personActive) return "Withdrawn";
  return e.active ? "" : "Not on this form";
}

const busy = ref("");
const problem = ref<unknown>(null);
async function toggle(e: FormEnumerator): Promise<void> {
  if (e.person && !e.personActive) return;
  if (e.active && !(await confirmDialog({ title: `Remove ${e.name} from this form?`, body: "Their code stops opening this form. Answers they already sent stay. You can assign them again later.", ok: "Remove from this form", danger: true }))) return;
  busy.value = e.id;
  problem.value = null;
  try { await postJson("/api/forms/enumerators", { form: id.value, id: e.id, active: !e.active }); await queryClient.invalidateQueries(); }
  catch (err) { problem.value = err; } finally { busy.value = ""; }
}
</script>

<template>
  <PageIntro title="Enumerators" lead="People who interview for this form. Each enumerator has one code for all their forms." tour="form-enumerators" />
  <ErrorLine :error="problem" />
  <QueryState :loading="q.isPending.value" :error="q.error.value" label="Loading enumerators…" @retry="q.refetch()">
    <EmptyState v-if="!rows.length" icon="phone" title="Nobody is assigned yet" body="Use Assign to add enumerators." />
    <SectionList v-else heading="Assigned" data-tour="assigned">
      <ListRow v-for="e in rows" :key="e.id" :title="e.name" icon="phone" :sub="busy === e.id ? 'Saving…' : line(e)" :tag="state(e) || undefined" :tag-off="Boolean(state(e))" @click="toggle(e)" />
    </SectionList>
  </QueryState>
  <p class="hint">Tap someone to remove them from this form or assign them again.<template v-if="can('enumerators')"> Withdrawn people are restored on <RouterLink :to="{ name: 'enumerators' }">Team › Enumerators</RouterLink>, where you also manage codes.</template></p>
</template>
