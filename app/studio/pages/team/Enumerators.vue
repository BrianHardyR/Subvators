<script setup lang="ts">
// Enumerators: the field team. Each person has one code for every form they're assigned to.
import { ref } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { ago, plural } from "@/lib/format.js";
import type { FieldPerson, FieldTeam, OlderCode, PersonAdded } from "@shared/api/team.js";

usePage({ title: "Enumerators", back: { to: { name: "team" }, label: "Team" }, action: { label: "Add enumerator", to: { name: "enumerator-new" } } });
const roster = useApi<FieldTeam>(keys.roster, "/api/enumerators");
const adopt = useSend<PersonAdded, { adopt: string }>("/api/enumerators");
const moved = ref<PersonAdded | null>(null);

function line(p: FieldPerson): string {
  const on = p.forms.filter((f) => f.active).length;
  return [on ? plural(on, "form", "forms") : "No forms yet", plural(p.responses, "answer", "answers"), p.last ? `last sent ${ago(p.last)}` : ""].filter(Boolean).join(" · ");
}
const olderLine = (o: OlderCode): string => [o.title, plural(o.responses, "answer", "answers"), o.active ? "" : "stopped"].filter(Boolean).join(" · ");

async function moveOnto(o: OlderCode): Promise<void> {
  moved.value = await adopt.mutateAsync({ adopt: o.id }).catch(() => null);
}
</script>

<template>
  <PageIntro title="Enumerators" lead="Everyone who interviews people for you. One code per person works on every form they're assigned to." tour="enumerators" />
  <ShownOnce
    v-if="moved" title="Enumerator code" :who="`${moved.person.name} (${plural(moved.forms ?? 0, 'form', 'forms')})`" :value="moved.code"
    note="Shown only once. It works on every form they're assigned to, and their older form-only codes have stopped working. Give it to them in person or by phone."
    @done="moved = null"
  />
  <QueryState :loading="roster.isPending.value" :error="roster.error.value" label="Loading the field team…" @retry="roster.refetch()">
    <template v-if="roster.data.value">
      <EmptyState v-if="!roster.data.value.people.length" icon="phone" title="No enumerators yet" body="Choose Add enumerator to make someone's code and pick their forms." />
      <SectionList v-else data-tour="roster">
        <ListRow
          v-for="p in roster.data.value.people" :key="p.id"
          :title="p.name" icon="phone" :sub="line(p)" :to="{ name: 'enumerator', params: { id: p.id } }"
          :tag="p.active ? undefined : 'Stopped'" :tag-off="!p.active"
        />
      </SectionList>
      <template v-if="roster.data.value.older.length">
        <SectionList heading="Older form-only codes" data-tour="older">
          <ListRow
            v-for="o in roster.data.value.older" :key="o.id"
            :title="`Move ${o.name} to the team list`" icon="team" :sub="olderLine(o)" tag="Move" @click="moveOnto(o)"
          />
        </SectionList>
        <p class="hint">Codes made before the team list, one per form. Moving someone gives them one code for all their forms; their older codes of the same name move with them and stop working.</p>
      </template>
      <ErrorLine :error="adopt.error.value" />
    </template>
  </QueryState>
</template>
