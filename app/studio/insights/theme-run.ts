// Making or remaking a question's AI themes. The grouping is saved on the server; the dashboard then
// reloads its answers, and the themes arrive as a chart card of their own (engine.ts, themes.ts).
import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { Question } from "@shared/form.js";
import type { AiThemesReply } from "@shared/api/ai.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog } from "@/lib/dialog.js";
import type { Dashboard } from "./engine.js";
import { useInsights } from "./context.js";

export type ThemeRun = {
  /** "q1", or "q1_other" for a question's "Other" answers. */
  key: string;
  saved: ComputedRef<AiThemesReply | undefined>;
  busy: Ref<boolean>;
  problem: Ref<string>;
  make: () => Promise<void>;
  remake: () => Promise<void>;
};

export function useThemeRun(dash: Dashboard, q: Question, other: boolean): ThemeRun {
  const ctx = useInsights();
  const key = other ? `${q.id}_other` : q.id;
  const saved = computed(() => dash.D.themes[key]);
  const busy = ref(false), problem = ref("");
  async function run(fresh: boolean): Promise<void> {
    if (busy.value) return;
    busy.value = true; problem.value = "";
    try {
      const D = dash.D;
      await postJson<AiThemesReply>("/api/ai/themes", { form: D.form.id, question: q.id, version: D.allVersions ? "all" : D.version, test: D.test, other, fresh });
      await ctx.reload();
    } catch (e) {
      problem.value = e instanceof Error ? e.message : String(e);
    } finally { busy.value = false; }
  }
  async function remake(): Promise<void> {
    const yes = await confirmDialog({ title: "Regenerate the themes?", body: "The AI groups the answers again, including any that came in since. The current themes are replaced for everyone on the team, and a filter on a theme that is no longer there is cleared.", ok: "Regenerate" });
    if (yes) await run(true);
  }
  return { key, saved, busy, problem, make: () => run(false), remake };
}

/** The scroll target of a grouping's chart card. */
export const themesAnchor = (key: string): string => `themes-${key}`;
