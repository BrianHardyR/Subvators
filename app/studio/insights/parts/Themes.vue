<script setup lang="ts">
// AI themes for written answers. Saved on the server once made and loaded with the page, so they stay
// until someone regenerates them. Counts follow the filters; tapping a theme filters the whole page.
import { computed, ref } from "vue";
import type { Question } from "@shared/form.js";
import type { AiThemesReply } from "@shared/api/ai.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog } from "@/lib/dialog.js";
import BusyButton from "@/studio/editor/BusyButton.vue";
import type { Dashboard } from "../engine.js";
import { useInsights } from "../context.js";

const props = defineProps<{ dash: Dashboard; q: Question; other: boolean }>();
const ctx = useInsights();
const key = computed(() => (props.other ? `${props.q.id}_other` : props.q.id));
const saved = computed<AiThemesReply | undefined>(() => ctx.themes.value[key.value]);
const busy = ref(false);
const problem = ref("");
const idOf = (i: number): string => `${key.value}:${i}`;

async function run(fresh: boolean): Promise<void> {
  if (busy.value) return;
  busy.value = true; problem.value = "";
  try {
    const D = props.dash.D;
    const r = await postJson<AiThemesReply>("/api/ai/themes", { form: D.form.id, question: props.q.id, version: D.allVersions ? "all" : D.version, test: D.test, other: props.other, fresh });
    if (props.dash.theme?.id.startsWith(`${key.value}:`)) props.dash.setTheme(null);
    ctx.themes.value = { ...ctx.themes.value, [key.value]: r };
  } catch (e) {
    problem.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = false; }
}
async function regenerate(): Promise<void> {
  const yes = await confirmDialog({ title: "Regenerate the themes?", body: "The AI groups the answers again, including any that came in since. The current themes are replaced for everyone on the team.", ok: "Regenerate" });
  if (yes) await run(true);
}

const rows = computed(() => {
  const r = saved.value;
  if (!r) return [];
  props.dash.tick.value;
  // Counts follow every filter except the theme filter itself.
  const shown = new Set(props.dash.rowsExcept("theme").map((d) => d.r.uid));
  const list = r.themes.map((t, i) => ({ t, id: idOf(i), n: t.uids.filter((u) => shown.has(u)).length }));
  const max = Math.max(1, ...list.map((x) => x.n));
  return list.map((x) => ({ ...x, w: Math.round((x.n / max) * 100) })).sort((a, b) => b.n - a.n);
});
const active = computed(() => (props.dash.tick.value, props.dash.theme?.id ?? ""));
const info = computed(() => {
  const r = saved.value;
  if (!r) return "";
  const since = r.savedAt ? ` on ${new Date(r.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "";
  return `Grouped by AI from ${r.grouped} of ${r.total} written answers${since}. Counts follow your filters; tap a theme to show only those people. Check the examples before quoting.${r.note ? ` AI note: ${r.note}` : ""}`;
});
</script>

<template>
  <div class="themes">
    <template v-if="!saved">
      <BusyButton class="button outline small" :busy="busy" label="Group into themes (AI)" busy-label="Grouping… about 20 seconds" @click="run(false)" />
      <p v-if="problem" class="error">{{ problem }}</p>
      <p v-else class="hint">Sends these written answers (up to the latest 400) to the AI to group. Only the answer text goes, but that includes anything people wrote in it, such as a name.</p>
    </template>
    <div v-else class="themelist">
      <h3>Themes</h3>
      <ul class="themerows">
        <li v-for="x in rows" :key="x.id">
          <button type="button" class="tpick" :aria-pressed="active === x.id" title="Show only the people in this theme" @click="dash.setTheme({ id: x.id, name: x.t.name, uids: x.t.uids })">
            <span class="thead"><strong>{{ x.t.name }}</strong><span class="tcount">{{ x.n }}</span></span>
            <span class="ttrack"><span class="tbar" :style="{ width: `${x.w}%` }" /></span>
          </button>
          <p class="hint">{{ x.t.description }}</p>
          <details><summary>Examples</summary><ul class="quotes small"><li v-for="(e, i) in x.t.examples" :key="i">{{ e }}</li></ul></details>
        </li>
      </ul>
      <p class="hint themeinfo">{{ info }}</p>
      <p v-if="problem" class="error">{{ problem }}</p>
      <div class="themetools"><BusyButton class="button outline small" :busy="busy" label="Regenerate themes" busy-label="Grouping… about 20 seconds" @click="regenerate" /></div>
    </div>
  </div>
</template>
