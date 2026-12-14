<script setup lang="ts">
// Put people on this form: pick from the team's enumerators, or add someone new (their code shows once).
// Adding someone new makes a code, so it is there only for people with the enumerators scope too.
import { computed, ref, useId } from "vue";
import { useRouter } from "vue-router";
import type { EnumeratorIssued, FormEnumerators } from "@shared/api/forms.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { postJson } from "@/lib/api.js";
import { formLink } from "@/lib/format.js";
import { keys, queryClient, useApi } from "@/lib/query.js";
import { openShare } from "@/lib/share.js";

const router = useRouter();
const can = useCan();
const { id, form } = useFormFromRoute();
const q = useApi<FormEnumerators>(() => keys.formEnumerators(id.value), () => `/api/forms/enumerators?form=${encodeURIComponent(id.value)}`, { enabled: computed(() => Boolean(id.value)) });
const others = computed(() => q.data.value?.others ?? []);
const back = computed(() => ({ name: "form-enumerators", params: { form: id.value } }));

const picked = ref<string[]>([]);
const name = ref("");
const nameId = useId();
const busy = ref(false);
const problem = ref<unknown>(null);
const issued = ref<EnumeratorIssued | null>(null);
usePage(() => ({ title: issued.value ? "Code made" : "Assign", back: { to: back.value, label: "Enumerators" } }));

async function assign(): Promise<void> {
  busy.value = true;
  problem.value = null;
  try {
    for (const person of picked.value) await postJson("/api/forms/enumerators", { form: id.value, person });
    await queryClient.invalidateQueries();
    await router.replace(back.value);
  } catch (err) { problem.value = err; } finally { busy.value = false; }
}
async function addNew(): Promise<void> {
  const n = name.value.trim();
  if (!n) return;
  busy.value = true;
  problem.value = null;
  try {
    issued.value = await postJson<EnumeratorIssued>("/api/forms/enumerators", { form: id.value, name: n });
    await queryClient.invalidateQueries();
  } catch (err) { problem.value = err; } finally { busy.value = false; }
}
const share = (): Promise<void> => openShare({
  title: `Send ${issued.value?.name ?? ""} their code`, url: formLink(id.value),
  note: `Open this link, then sign in with the code ${issued.value?.code ?? ""}. Keep the code private: it works for all your forms.`,
  file: id.value, label: form.value?.title ?? "", shareTitle: form.value?.title ?? "Form",
});
</script>

<template>
  <template v-if="issued">
    <PageIntro :title="`${issued.name} is on this form`" lead="This is their code. It shows only now: write it down or send it to them before you leave this page." />
    <p class="temp code">{{ issued.code }}</p>
    <div class="actions-row">
      <button class="button" type="button" @click="share">Send the link and code…</button>
      <RouterLink class="button outline" :to="back">Done</RouterLink>
    </div>
    <p class="hint">Lost codes can be replaced on Team › Enumerators.</p>
  </template>
  <template v-else>
    <PageIntro title="Assign enumerators" :lead="can('enumerators') ? 'Pick people already on the team, or add someone new.' : 'Pick people already on the team.'" tour="assign" />
    <ErrorLine :error="problem" />
    <QueryState :loading="q.isPending.value" :error="q.error.value" label="Loading the team…" @retry="q.refetch()">
      <form v-if="others.length" class="panel addform" data-tour="assign-team" @submit.prevent="assign">
        <h2>From your team</h2>
        <label v-for="o in others" :key="o.id" class="pick"><input v-model="picked" type="checkbox" :value="o.id" /> {{ o.name }}</label>
        <button class="button" type="submit" :disabled="busy || !picked.length">{{ busy && picked.length ? "Assigning…" : picked.length ? `Assign ${picked.length}` : "Assign" }}</button>
      </form>
      <p v-else class="hint">Everyone on the team is already on this form.</p>
    </QueryState>
    <form v-if="can('enumerators')" class="panel addform" data-tour="assign-new" @submit.prevent="addNew">
      <h2>Someone new</h2>
      <label :for="nameId">Their name</label>
      <input :id="nameId" v-model="name" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Grace A.">
      <p class="hint">They get one code that works for every form you assign them.</p>
      <button class="button" type="submit" :disabled="busy || !name.trim()">Add and make a code</button>
    </form>
  </template>
</template>

<style scoped>
.panel.addform .pick { display: flex; gap: 10px; align-items: center; min-height: 44px; margin: 0; font-weight: 400; font-size: 16px; }
.pick input { width: 20px; height: 20px; }
.addform { margin-bottom: 16px; }
.code { font-size: 1.6rem; letter-spacing: .12em; text-align: center; padding: 16px; user-select: all; }
</style>
