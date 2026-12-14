// Small helpers shared by the dashboard: a form's words in its main language, answers' labels and order.
import type { FormDefinition, Question } from "../../../shared/form.js";

export type Key = string | number;

/** Text in the form's first language. */
export const tr = (def: FormDefinition, t: Record<string, string> | undefined | null): string => (t ? t[def.languages[0] ?? "en"] ?? "" : "");
export const pct = (v: number, base: number): string => (base ? `${Math.round((v / base) * 100)}%` : "0%");
export const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
/** Cut at a word boundary to at most n characters, with "…" (a single long word is cut inside). */
export const fitWords = (s: string, n: number): string => {
  if (s.length <= n) return s;
  const cut = s.slice(0, Math.max(1, n - 1));
  const sp = s.slice(0, n).lastIndexOf(" "); // a space right after the cut still ends a whole word
  return `${(sp > n * 0.4 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, "")}…`;
};
export const short = (s: unknown, n = 60): string => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
export const hasOptions = (q: Question): boolean => q.type === "one" || q.type === "many" || q.type === "scale";

/** Answer id → label, including "Other" and yes/no for consent. */
export function answerLabels(def: FormDefinition, q: Question): Record<string, string> {
  const m: Record<string, string> = {};
  if (q.type === "consent") { m.yes = "Yes"; m.no = "No"; }
  for (const o of q.options ?? []) m[o.id] = tr(def, o.label) || o.id;
  if (q.other) m.other = "Other";
  return m;
}
export function answerOrder(q: Question): string[] {
  if (q.type === "consent") return ["yes", "no"];
  return (q.options ?? []).map((o) => o.id).concat(q.other ? ["other"] : []);
}
/** Ordered answers (scales, age groups, frequencies) keep their order; others sort by count. */
export const keepsOrder = (q: Question): boolean => q.type === "scale" || q.type === "consent" || q.role === "age" || q.role === "place" || (q.options ?? []).length <= 4;

export const MODE_WORDS: Record<string, string> = { interviewer: "Interviewer-led", self: "Self-completed", both: "Respondents and enumerators" };
