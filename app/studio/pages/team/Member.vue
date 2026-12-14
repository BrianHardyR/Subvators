<script setup lang="ts">
// One member: what they can do (their scopes, one switch each; admins can do everything), their role, a new
// temporary password, and disabling their sign-in. Nobody changes their own access here, and the setup
// account keeps its role and password. Each switch saves at once.
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import SwitchRow from "@/studio/components/SwitchRow.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { confirmDialog } from "@/lib/dialog.js";
import type { MemberAction, MembersReply, MemberUpdated } from "@shared/api/team-members.js";
import { roleName } from "@/lib/format.js";
import { IMPLIES, MEMBER_SCOPES, scopeInfo, type Scope, type ScopeInfo } from "@shared/scopes.js";

const route = useRoute();
const email = computed(() => String(route.params.email ?? ""));
const team = useApi<MembersReply>(keys.team, "/api/team");
const member = computed(() => team.data.value?.members.find((m) => m.email === email.value));
const isYou = computed(() => team.data.value?.you === email.value);
usePage(() => ({ title: member.value?.name ?? "Member", back: { to: { name: "members" }, label: "Members" } }));

const update = useSend<MemberUpdated, { email: string; action: MemberAction; scopes?: Scope[] }>("/api/team/update");
const temp = ref<string | null>(null);

const status = computed(() => {
  const m = member.value;
  if (!m) return "";
  const parts = [m.breakglass ? "Setup account (for getting back in)" : m.email, roleName(m.role)];
  if (m.disabled) parts.push("disabled");
  else if (m.mustReset && !m.breakglass) parts.push("hasn't chosen a password yet");
  return parts.join(" · ");
});

// A scope that another one brings with it (seeing enquiries, when they work on them) can't be switched off on its own.
const impliedBy = (id: Scope): Scope | undefined => member.value?.scopes.find((s) => IMPLIES[s] === id);
const saving = ref<Scope | null>(null);
function scopeLine(s: ScopeInfo): string {
  if (saving.value === s.id) return "Saving…";
  const by = impliedBy(s.id);
  return by ? `Included in ${scopeInfo(by).label}. ${s.description}` : s.description;
}
async function toggleScope(id: Scope): Promise<void> {
  const m = member.value;
  if (!m || saving.value || impliedBy(id)) return;
  const next = m.scopes.includes(id) ? m.scopes.filter((s) => s !== id) : [...m.scopes, id];
  saving.value = id;
  try { await update.mutateAsync({ email: m.email, action: "scopes", scopes: next }); } catch { /* shown below */ } finally { saving.value = null; }
}

async function act(action: MemberAction): Promise<void> {
  const m = member.value;
  if (!m) return;
  const ask: Record<MemberAction, () => Promise<boolean>> = {
    reset: () => confirmDialog({ title: `Give ${m.name} a new temporary password?`, body: "Their current password stops working, and they're signed out on every device. They choose their own password when they next sign in.", ok: "New temporary password" }),
    disable: () => confirmDialog({ title: `Disable ${m.name}?`, body: "They're signed out on every device and can't sign in until an admin enables them again. Their forms stay as they are.", ok: "Disable", danger: true }),
    enable: () => Promise.resolve(true),
    "make-admin": () => confirmDialog({ title: `Make ${m.name} an admin?`, body: "Admins can also add and remove members, change the privacy notice and download everything.", ok: "Make admin" }),
    "make-member": () => confirmDialog({ title: `Make ${m.name} a member?`, body: "They can no longer manage the team or the setup. Afterwards, choose what else they can do under What they can do.", ok: "Make member" }),
    scopes: () => Promise.resolve(true),
  };
  if (!(await ask[action]())) return;
  const r = await update.mutateAsync({ email: m.email, action }).catch(() => null);
  if (r?.temporaryPassword) temp.value = r.temporaryPassword;
}
</script>

<template>
  <QueryState :loading="team.isPending.value" :error="team.error.value" label="Loading…" @retry="team.refetch()">
    <template v-if="member">
      <PageIntro :title="member.name" :lead="status" tour="member" />
      <ShownOnce
        v-if="temp" title="Temporary password" :who="member.name" :value="temp"
        note="Shown only once. Give it to them in person or by phone. They must choose their own password when they first sign in."
        @done="temp = null"
      />
      <SectionList heading="What they can do" data-tour="scopes">
        <li v-if="member.role === 'admin'" class="static">
          <b>Everything</b><small>Admins can use every part of Studio, including the team and the setup.{{ member.breakglass || isYou ? "" : " To choose what they can do, make them a member." }}</small>
        </li>
        <template v-else>
          <SwitchRow
            v-for="s in MEMBER_SCOPES" :key="s.id"
            :title="s.label" :sub="scopeLine(s)" :on="member.scopes.includes(s.id)" :disabled="Boolean(impliedBy(s.id))"
            @toggle="toggleScope(s.id)"
          />
        </template>
      </SectionList>
      <p v-if="isYou" class="hint">This is you. Change your own password under Team › You; another admin can change your access.</p>
      <SectionList v-else heading="Manage" data-tour="member-manage">
        <ListRow v-if="!member.breakglass" title="Give a new temporary password" icon="key" sub="If they forgot theirs" @click="act('reset')" />
        <ListRow
          v-if="!member.breakglass" :title="member.role === 'admin' ? 'Make member' : 'Make admin'" :icon="member.role === 'admin' ? 'person' : 'shield'"
          :sub="member.role === 'admin' ? 'Now an admin: can do everything, including the team and the setup' : 'Now a member: can do what is switched on above'"
          @click="act(member.role === 'admin' ? 'make-member' : 'make-admin')"
        />
        <ListRow
          :title="member.disabled ? 'Enable' : 'Disable'" :icon="member.disabled ? 'play' : 'stop'"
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
