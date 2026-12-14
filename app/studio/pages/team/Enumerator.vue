<script setup lang="ts">
// One enumerator: their name, the forms they collect answers for, a new code, and stopping them.
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import FormChecks from "@/studio/components/team/FormChecks.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { confirmDialog, promptDialog } from "@/lib/dialog.js";
import { ago, formLink, plural, when } from "@/lib/format.js";
import { openShare } from "@/lib/share.js";
import type { CodeReplaced, FieldTeam } from "@shared/api/team.js";

type Change = { id: string; name?: string; active?: boolean; newCode?: true; assign?: string; unassign?: string };

const route = useRoute();
const id = computed(() => String(route.params.id ?? ""));
const roster = useApi<FieldTeam>(keys.roster, "/api/enumerators");
const person = computed(() => roster.data.value?.people.find((p) => p.id === id.value));
usePage(() => ({ title: person.value?.name ?? "Enumerator", back: { to: { name: "enumerators" }, label: "Enumerators" } }));

const change = useSend<Partial<CodeReplaced> & { ok?: boolean }, Change>("/api/enumerators");
const code = ref<string | null>(null);
const picked = ref<string[]>([]);
const busyForm = ref<string | null>(null);
watch(person, (p) => { picked.value = p ? p.forms.filter((f) => f.active).map((f) => f.id) : []; }, { immediate: true });

const status = computed(() => {
  const p = person.value;
  if (!p) return "";
  return [p.active ? "Active" : "Stopped", plural(p.responses, "answer", "answers"), p.last ? `last sent ${ago(p.last)}` : "nothing sent yet", `added ${when(p.created)}`].join(" · ");
});
const assigned = computed(() => (roster.data.value?.forms ?? []).filter((f) => picked.value.includes(f.id)));

async function toggle(form: string, on: boolean): Promise<void> {
  busyForm.value = form;
  const ok = await change.mutateAsync(on ? { id: id.value, assign: form } : { id: id.value, unassign: form }).catch(() => null);
  busyForm.value = null;
  if (!ok) picked.value = on ? picked.value.filter((f) => f !== form) : [...picked.value, form];
}

async function rename(): Promise<void> {
  const p = person.value;
  if (!p) return;
  const got = await promptDialog({ title: "Rename", fields: [{ label: "Name", value: p.name }], ok: "Save" });
  const name = got?.[0]?.trim();
  if (name && name !== p.name) await change.mutateAsync({ id: p.id, name }).catch(() => null);
}

async function newCode(): Promise<void> {
  const p = person.value;
  if (!p) return;
  const sure = await confirmDialog({ title: `Make a new code for ${p.name}?`, body: "Their current code stops working on every form. Phones already signed in keep working.", ok: "New code" });
  if (!sure) return;
  const reply = await change.mutateAsync({ id: p.id, newCode: true }).catch(() => null);
  if (reply?.code) code.value = reply.code;
}

async function setActive(active: boolean): Promise<void> {
  const p = person.value;
  if (!p) return;
  const sure = active
    ? await confirmDialog({ title: `Restart ${p.name}?`, body: "Their code works again on every form they're assigned to.", ok: "Restart" })
    : await confirmDialog({ title: `Stop ${p.name}?`, body: "Their code stops working on every form, and their phones can't send new interviews. Answers already sent are kept. You can restart them later.", ok: "Stop", danger: true });
  if (sure) await change.mutateAsync({ id: p.id, active }).catch(() => null);
}

function share(formId: string, title: string): void {
  void openShare({ title, url: formLink(formId), note: `Send this link to ${person.value?.name ?? "them"}. They sign in on it with their enumerator code.`, file: formId, label: title });
}
</script>

<template>
  <QueryState :loading="roster.isPending.value" :error="roster.error.value" label="Loading…" @retry="roster.refetch()">
    <template v-if="person">
      <PageIntro :title="person.name" :lead="status" tour="enumerator" />
      <ShownOnce
        v-if="code" title="New enumerator code" :who="person.name" :value="code"
        note="Shown only once. It works on every form they're assigned to. Give it to them in person or by phone; they enter it once on each phone."
        @done="code = null"
      />
      <FormChecks v-model="picked" data-tour="their-forms" :forms="roster.data.value?.forms ?? []" heading="Forms they collect answers for" :disabled="!person.active" :busy="busyForm" @toggle="toggle" />
      <SectionList v-if="person.active && assigned.length" heading="Form links to send them" data-tour="their-links">
        <ListRow v-for="f in assigned" :key="f.id" :title="f.title" icon="share" :sub="`/s/${f.id}`" tag="Share" @click="share(f.id, f.title)" />
      </SectionList>
      <SectionList heading="Manage" data-tour="enumerator-manage">
        <ListRow title="Rename" icon="edit" :sub="person.name" @click="rename" />
        <ListRow v-if="person.active" title="Make a new code" icon="key" sub="If they forgot it or someone else learned it" @click="newCode" />
        <ListRow v-if="person.active" title="Stop" icon="stop" sub="Their code stops working; answers already sent are kept" @click="setActive(false)" />
        <ListRow v-else title="Restart" icon="play" sub="Their code works again on their forms" @click="setActive(true)" />
      </SectionList>
      <ErrorLine :error="change.error.value" />
    </template>
    <template v-else>
      <PageIntro title="Enumerator not found" lead="They may have been moved or the link is out of date." />
      <RouterLink class="button outline" :to="{ name: 'enumerators' }">Back to Enumerators</RouterLink>
    </template>
  </QueryState>
</template>
