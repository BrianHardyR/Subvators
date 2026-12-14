<script setup lang="ts">
// Members: the people who sign in to Studio. Each opens their own page; adding opens its own page.
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import type { Member, MembersReply } from "@shared/api/team-members.js";
import { roleName } from "@/lib/format.js";
import { scopeSummary } from "@shared/scopes.js";

usePage({ title: "Members", back: { to: { name: "team" }, label: "Team" }, action: { label: "Add member", to: { name: "member-new" } } });
const team = useApi<MembersReply>(keys.team, "/api/team");

function line(m: Member, you: string): string {
  const parts = [m.breakglass ? "Setup account (for getting back in)" : m.email, `${roleName(m.role)}: ${scopeSummary(m.role, m.scopes).toLowerCase()}`];
  if (m.email === you) parts.push("you");
  if (m.mustReset && !m.breakglass) parts.push("hasn't chosen a password yet");
  return parts.join(" · ");
}
</script>

<template>
  <PageIntro title="Members" lead="People who sign in to Studio to make forms and read results." tour="members" />
  <QueryState :loading="team.isPending.value" :error="team.error.value" label="Loading the team…" @retry="team.refetch()">
    <SectionList v-if="team.data.value" data-tour="members-list">
      <ListRow
        v-for="m in team.data.value.members" :key="m.email"
        :title="m.name" icon="person" :sub="line(m, team.data.value.you)"
        :to="{ name: 'member', params: { email: m.email } }"
        :tag="m.disabled ? 'Disabled' : undefined" :tag-off="m.disabled"
      />
    </SectionList>
  </QueryState>
</template>
