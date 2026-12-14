<script setup lang="ts">
// One how-to guide: when you'd use it, and its steps. Opened from a tour's "Read the full guide", its back link
// returns to that page (?from=); opened from Help, it goes back to Help.
import { computed } from "vue";
import { RouterLink, useRoute } from "vue-router";
import PageIntro from "@/studio/components/PageIntro.vue";
import { usePage } from "@/studio/page.js";
import { guideById } from "@/studio/help/guide.js";

const route = useRoute();
const guide = computed(() => guideById(String(route.params.guide ?? "")));
const from = computed(() => { const f = route.query.from; return typeof f === "string" && f.startsWith("/") && !f.startsWith("//") ? f : null; });
usePage(() => ({ title: guide.value?.title ?? "Guide", back: from.value ? { to: from.value, label: "Back" } : { to: { name: "help" }, label: "Help" } }));
</script>

<template>
  <template v-if="guide">
    <PageIntro :title="guide.title" :lead="guide.when" />
    <ol class="panel steps">
      <li v-for="(s, i) in guide.steps" :key="i">{{ s }}</li>
    </ol>
    <RouterLink class="link" :to="{ name: 'help' }">All guides</RouterLink>
  </template>
  <template v-else>
    <PageIntro title="Guide not found" lead="This guide may have moved. Every guide is listed under Help." />
    <RouterLink class="button outline" :to="{ name: 'help' }">Back to Help</RouterLink>
  </template>
</template>

<style scoped>
.steps { display: grid; gap: 10px; margin: 0 0 16px; padding: 16px 16px 16px 36px; }
.steps li { overflow-wrap: anywhere; line-height: 1.5; }
</style>
