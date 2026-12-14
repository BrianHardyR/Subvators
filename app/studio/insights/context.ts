// What the dashboard's sections share while one form is open: the loaded answers and their filters
// (the Dashboard object), the questions that can be compared and the chosen breakdown. Saved AI themes
// come with the answers (InsightsData.themes).
// Provided by pages/insights/Dashboard.vue; the sections read it with useInsights().
import { inject, type ComputedRef, type InjectionKey, type Ref, type ShallowRef } from "vue";
import type { Dashboard } from "./engine.js";
import type { Var } from "./analysis.js";

export type InsightsContext = {
  dash: ShallowRef<Dashboard | null>;
  vars: ComputedRef<Var[]>;
  /** "Break down every chart by" this variable's id, or "". */
  breakdown: Ref<string>;
  /** Reload the answers (after saving targets, models, analysis values or AI themes). */
  reload: () => Promise<void>;
};
export const INSIGHTS: InjectionKey<InsightsContext> = Symbol("insights");

export function useInsights(): InsightsContext {
  const ctx = inject(INSIGHTS);
  if (!ctx) throw new Error("useInsights() outside the dashboard");
  return ctx;
}
/** The open dashboard; the section pages render only once it has loaded. */
export function useDash(): Dashboard {
  const d = useInsights().dash.value;
  if (!d) throw new Error("The dashboard hasn't loaded");
  return d;
}
