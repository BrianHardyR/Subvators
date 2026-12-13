<script setup lang="ts">
// Add enumerator: their name and forms, then their code, shown once, with the form links to share.
import { ref } from "vue";
import { RouterLink } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import FormChecks from "@/studio/components/team/FormChecks.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { formLink } from "@/lib/format.js";
import { openShare } from "@/lib/share.js";
import type { CodeForm, FieldTeam, PersonAdded } from "@shared/api/team.js";

usePage({ title: "Add enumerator", back: { to: { name: "enumerators" }, label: "Enumerators" } });
const roster = useApi<FieldTeam>(keys.roster, "/api/enumerators");
const add = useSend<PersonAdded, { name: string; forms: string[] }>("/api/enumerators");
const name = ref("");
const picked = ref<string[]>([]);
const added = ref<{ result: PersonAdded; forms: CodeForm[] } | null>(null);

async function submit(): Promise<void> {
  const result = await add.mutateAsync({ name: name.value, forms: picked.value }).catch(() => null);
  if (!result) return;
  added.value = { result, forms: (roster.data.value?.forms ?? []).filter((f) => picked.value.includes(f.id)) };
  name.value = "";
  picked.value = [];
}

function share(f: CodeForm): void {
  if (!added.value) return;
  void openShare({ title: f.title, url: formLink(f.id), note: `${added.value.result.person.name} signs in on this form with their code.`, file: f.id, label: f.title });
}
</script>

<template>
  <PageIntro title="Add enumerator" lead="Type their name as the team knows them, and pick the forms they'll collect answers for." guide="field-team" />
  <template v-if="added">
    <ShownOnce
      title="Enumerator code" :who="added.result.person.name" :value="added.result.code"
      note="Shown only once. It works on every form they're assigned to. Give it to them in person or by phone, with the form links; they enter it once on each phone."
      @done="added = null"
    >
      <SectionList v-if="added.forms.length" heading="Their form links">
        <li v-for="f in added.forms" :key="f.id" class="static sharerow">
          <span><b>{{ f.title }}</b><small>/s/{{ f.id }}</small></span>
          <button class="button small outline" type="button" @click="share(f)">Share</button>
        </li>
      </SectionList>
      <RouterLink class="button outline small" :to="{ name: 'enumerator', params: { id: added.result.person.id } }">Open {{ added.result.person.name }}'s page</RouterLink>
    </ShownOnce>
  </template>
  <form v-else class="addform" novalidate @submit.prevent="submit">
    <div class="panel">
      <label for="field-name">Name</label>
      <input id="field-name" v-model="name" type="text" autocomplete="off" maxlength="80" required>
    </div>
    <QueryState :loading="roster.isPending.value" :error="roster.error.value" :rows="2" @retry="roster.refetch()">
      <FormChecks v-if="roster.data.value" v-model="picked" :forms="roster.data.value.forms" heading="Forms they collect answers for" />
    </QueryState>
    <ErrorLine :error="add.error.value" />
    <button class="button" type="submit" :disabled="add.isPending.value">{{ add.isPending.value ? "Adding…" : "Add and make their code" }}</button>
  </form>
</template>

<style scoped>
.addform { display: grid; gap: 14px; }
.addform .panel { display: grid; gap: 6px; }
.addform .button { margin: 0; justify-self: start; }
.sharerow { display: flex !important; align-items: center; justify-content: space-between; gap: 12px; }
.sharerow span { display: grid; gap: 2px; min-width: 0; }
.sharerow small { color: var(--muted); overflow-wrap: anywhere; }
.sharerow .button { margin: 0; flex: none; }
</style>
