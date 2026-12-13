<script setup lang="ts">
import PageIntro from "@/studio/components/PageIntro.vue";
import { usePage } from "@/studio/page.js";
usePage({ title: "You" });
</script>

<template>
  <PageIntro title="You" lead="Being built." />
</template>
