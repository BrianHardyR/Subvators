<script setup lang="ts">
// Add member: name, email and role, then their temporary password, shown once.
import { ref } from "vue";
import { RouterLink } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import ShownOnce from "@/studio/components/team/ShownOnce.vue";
import { usePage } from "@/studio/page.js";
import { useSend } from "@/lib/query.js";
import type { Role } from "@shared/api/auth.js";
import type { MemberAdded } from "@shared/api/team-members.js";
import { DEFAULT_SCOPES, scopeSummary } from "@shared/scopes.js";

usePage({ title: "Add member", back: { to: { name: "members" }, label: "Members" } });
const name = ref("");
const email = ref("");
const role = ref<Role>("member");
const add = useSend<MemberAdded, { name: string; email: string; role: Role }>("/api/team");
const added = ref<MemberAdded | null>(null);

async function submit(): Promise<void> {
  added.value = await add.mutateAsync({ name: name.value, email: email.value, role: role.value }).catch(() => null);
  if (added.value) { name.value = ""; email.value = ""; role.value = "member"; }
}
</script>

<template>
  <PageIntro title="Add member" lead="They get a temporary password and choose their own when they first sign in." tour="new-member" />
  <ShownOnce
    v-if="added" title="Temporary password" :who="added.name" :value="added.temporaryPassword"
    note="Shown only once. Give it to them in person or by phone. They must choose their own password when they first sign in."
    @done="added = null"
  >
    <RouterLink class="button outline small" :to="{ name: 'members' }">Back to Members</RouterLink>
  </ShownOnce>
  <form v-else class="panel addform" novalidate @submit.prevent="submit">
    <h2>Their details</h2>
    <label for="add-name">Name</label>
    <input id="add-name" v-model="name" type="text" autocomplete="off" required>
    <label for="add-email">Email</label>
    <input id="add-email" v-model="email" type="email" autocomplete="off" autocapitalize="none" spellcheck="false" required>
    <label for="add-role">Role</label>
    <select id="add-role" v-model="role" aria-describedby="add-role-hint">
      <option value="member">Member</option>
      <option value="admin">Admin</option>
    </select>
    <p id="add-role-hint" class="hint">{{ role === "admin" ? "Admins can do everything, including the team and the setup." : `Members start with ${scopeSummary('member', DEFAULT_SCOPES)}. Change what they can do on their page.` }}</p>
    <ErrorLine :error="add.error.value" />
    <button class="button" type="submit" :disabled="add.isPending.value">{{ add.isPending.value ? "Adding…" : "Add and make a temporary password" }}</button>
  </form>
</template>
