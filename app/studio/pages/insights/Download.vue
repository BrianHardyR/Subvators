<script setup lang="ts">
// Download: every answer, or only those matching the filters, as a spreadsheet (CSV), with what each
// column means. Names and phone numbers are never in the file.
import { localDay } from "@/studio/insights/dates.js";
import { computed } from "vue";
import { useDash } from "@/studio/insights/context.js";
import { COLUMNS, questionColumns, toCsv } from "@/studio/insights/csv.js";
import { saveFile } from "@/lib/save-file.js";
import { plural } from "@/lib/format.js";
import Icon from "@/studio/components/Icon.vue";

const dash = useDash();
const shown = computed(() => (dash.tick.value, dash.shown));
const name = (part: string): string => `${dash.D.form.id}${dash.D.test ? "-test" : ""}-${part}-${localDay(new Date())}.csv`;
const all = (): void => saveFile(toCsv(dash.def, dash.rows.map((d) => d.r), dash.themes), name("all"));
const filtered = (): void => saveFile(toCsv(dash.def, dash.filtered().map((d) => d.r), dash.themes), name("filtered"));
const qcols = questionColumns(dash.def, dash.themes);
</script>

<template>
  <section class="block" aria-labelledby="h-download">
    <header class="blockhead">
      <h2 id="h-download">Download</h2>
      <p class="lead">One row per interview{{ dash.D.test ? " (test answers only)" : "" }}. Names and phone numbers are never included, and locations are rounded.</p>
    </header>
    <div class="dlrow">
      <button type="button" class="button" :disabled="!dash.size" @click="all"><Icon name="download" /> All {{ plural(dash.size, "interview", "interviews") }}</button>
      <button type="button" class="button outline" :disabled="!shown || shown === dash.size" @click="filtered"><Icon name="download" /> The {{ plural(shown, "interview", "interviews") }} matching your filters</button>
    </div>
    <h3>What each column means</h3>
    <div class="scroll">
      <table class="plaintable colnotes">
        <thead><tr><th>Column</th><th>Meaning</th></tr></thead>
        <tbody>
          <tr v-for="[c, m] in COLUMNS" :key="c"><td><code>{{ c }}</code></td><td>{{ m }}</td></tr>
          <tr v-for="[c, m] in qcols" :key="`q-${c}`"><td><code>{{ c }}</code></td><td>{{ m }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
