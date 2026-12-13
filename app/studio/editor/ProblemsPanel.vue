<script setup lang="ts">
// What the last save found: problems that block saving, and warnings to check before publishing.
import { useEditor } from "./state.js";
const ed = useEditor();
</script>

<template>
  <section v-if="ed.st.problems && (ed.st.problems.errors.length || ed.st.problems.warnings.length)" class="panel problems">
    <h2>To check</h2>
    <template v-if="ed.st.problems.errors.length">
      <p class="label">Must fix before saving</p>
      <ul><li v-for="(m, k) in ed.st.problems.errors" :key="k" class="error">{{ m }}</li></ul>
    </template>
    <template v-if="ed.st.problems.warnings.length">
      <p class="label">Check before publishing</p>
      <ul><li v-for="(m, k) in ed.st.problems.warnings" :key="k">{{ m }}</li></ul>
    </template>
  </section>
</template>
