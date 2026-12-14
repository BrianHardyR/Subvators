<script setup lang="ts">
// One member: their role, a new temporary password, and disabling their sign-in.
// Nobody changes their own access here, and the setup account keeps its role and password.
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { confirmDialog } from "@/lib/dialog.js";
import type { MemberAction, MembersReply, MemberUpdated } from "@shared/api/team-members.js";
import { roleName } from "@/lib/format.js";

const route = useRoute();
const email = computed(() => String(route.params.email ?? ""));
const team = useApi<MembersReply>(keys.team, "/api/team");
const member = computed(() => team.data.value?.members.find((m) => m.email === email.value));
const isYou = computed(() => team.data.value?.you === email.value);
usePage(() => ({ title: member.value?.name ?? "Member", back: { to: { name: "members" }, label: "Members" } }));

const update = useSend<MemberUpdated, { email: string; action: MemberAction }>("/api/team/update");
const temp = ref<string | null>(null);

const status = computed(() => {
  const m = member.value;
  if (!m) return "";
  const parts = [m.breakglass ? "Setup account (for getting back in)" : m.email, roleName(m.role)];
  if (m.disabled) parts.push("disabled");
  else if (m.mustReset && !m.breakglass) parts.push("hasn't chosen a password yet");
  return parts.join(" · ");
});

async function act(action: MemberAction): Promise<void> {
  const m = member.value;
  if (!m) return;
  const ask: Record<MemberAction, () => Promise<boolean>> = {
    reset: () => confirmDialog({ title: `Give ${m.name} a new temporary password?`, body: "Their current password stops working, and they're signed out on every device. They choose their own password when they next sign in.", ok: "New temporary password" }),
    disable: () => confirmDialog({ title: `Disable ${m.name}?`, body: "They're signed out on every device and can't sign in until an admin enables them again. Their forms stay as they are.", ok: "Disable", danger: true }),
    enable: () => Promise.resolve(true),
    "make-admin": () => confirmDialog({ title: `Make ${m.name} an admin?`, body: "Admins can also add and remove members, change the privacy notice and download everything.", ok: "Make admin" }),
    "make-member": () => confirmDialog({ title: `Make ${m.name} a member?`, body: "They keep making forms and reading results, but can no longer manage the team or the setup.", ok: "Make member" }),
  };
  if (!(await ask[action]())) return;
  const r = await update.mutateAsync({ email: m.email, action }).catch(() => null);
  if (r?.temporaryPassword) temp.value = r.temporaryPassword;
}
</script>

<template>
  <QueryState :loading="team.isPending.value" :error="team.error.value" label="Loading…" @retry="team.refetch()">
    <template v-if="member">
      <PageIntro :title="member.name" :lead="status" guide="members" />
      <ShownOnce
        v-if="temp" title="Temporary password" :who="member.name" :value="temp"
        note="Shown only once. Give it to them in person or by phone. They must choose their own password when they first sign in."
        @done="temp = null"
      />
      <p v-if="isYou" class="hint">This is you. Change your own password under Team › You; another admin can change your access.</p>
      <SectionList v-else heading="Manage">
        <ListRow v-if="!member.breakglass" title="Give a new temporary password" sub="If they forgot theirs" @click="act('reset')" />
        <ListRow
          v-if="!member.breakglass" :title="member.role === 'admin' ? 'Make member' : 'Make admin'"
          :sub="member.role === 'admin' ? 'Now an admin: manages the team and the setup' : 'Now a member: makes forms and reads results'"
          @click="act(member.role === 'admin' ? 'make-member' : 'make-admin')"
        />
        <ListRow
          :title="member.disabled ? 'Enable' : 'Disable'"
          :sub="member.disabled ? 'Let them sign in again' : 'Stop them signing in, on every device'"
          @click="act(member.disabled ? 'enable' : 'disable')"
        />
      </SectionList>
      <ErrorLine :error="update.error.value" />
    </template>
    <template v-else>
      <PageIntro title="Member" />
      <p class="hint">There's no team member with that email.</p>
    </template>
  </QueryState>
</template>
