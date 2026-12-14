<script setup lang="ts">
// Shown in place of a page the signed-in member's scopes don't cover (an old bookmark or a shared link):
// what the page needs, in plain words, and who can give it. Pages they can't use are never linked.
import { computed } from "vue";
import { RouterLink } from "vue-router";
import PageIntro from "./PageIntro.vue";
import { usePage } from "@/studio/page.js";
import { scopeInfo, type Scope } from "@shared/scopes.js";

const props = defineProps<{ scope: Scope }>();
const info = computed(() => scopeInfo(props.scope));
usePage({ title: "No access" });
</script>

<template>
  <PageIntro
    title="You don't have access to this"
    :lead="scope === 'team'
      ? 'Only admins can open this page.'
      : `This page is part of ${info.label}: ${info.description.charAt(0).toLowerCase()}${info.description.slice(1)} Your account doesn't include it.`"
  />
  <p class="hint">{{ scope === "team" ? "Ask an admin on your team if you need something changed here." : "If you need it, ask an admin on your team to switch it on for you under Team › Members." }}</p>
  <div class="actions-row">
    <RouterLink class="button" :to="{ name: 'home' }">Go to Home</RouterLink>
  </div>
</template>
