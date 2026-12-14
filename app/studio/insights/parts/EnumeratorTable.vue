<script setup lang="ts">
// Each enumerator's interviews and when they last sent (all versions, real answers only).
import type { InsightsData } from "@shared/api/insights.js";
import { fmtDate } from "../labels.js";
defineProps<{ enumerators: InsightsData["enumerators"] }>();
</script>

<template>
  <div class="scroll">
    <table class="plaintable">
      <thead><tr><th>Enumerator</th><th>Interviews</th><th>Last sent</th></tr></thead>
      <tbody>
        <tr v-for="e in enumerators" :key="e.name"><td>{{ e.name }}{{ e.active ? "" : " (code withdrawn)" }}</td><td>{{ e.responses }}</td><td>{{ fmtDate(e.last) }}</td></tr>
      </tbody>
    </table>
  </div>
</template>
