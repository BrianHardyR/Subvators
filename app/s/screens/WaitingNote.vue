<script setup lang="ts">
// On the closed and can't-open screens: interviews saved on this phone that are still being sent.
import { computed } from "vue";
import { interviewsFor } from "../outbox.js";
import { phone } from "../phone.js";

const left = computed(() => interviewsFor(phone.formId, Boolean(phone.preview)).filter((m) => m.status !== "success").length);
</script>

<template>
  <p v-if="left" class="note">{{ left === 1 ? "1 interview saved on this phone is still being sent." : `${left} interviews saved on this phone are still being sent.` }}</p>
</template>
