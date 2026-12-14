// AI theme groupings, read for the dashboard. A grouping puts each written answer (or "Other" answer)
// in at most one theme, so it works like a one-answer question: it gets its own chart card, filters,
// breakdown table and test, can itself be the breakdown, and is a column in downloads.
// Plain TypeScript, no page code.
import type { FormDefinition, Question } from "../../../shared/form.js";
import type { AiThemesReply, SavedTheme } from "../../../shared/api/ai.js";

/** The key for people whose answer is in no theme (left out by the AI, or sent after grouping). */
export const NOT_THEMED = "__none";
export const NOT_THEMED_LABEL = "Not in a theme";

export type ThemeGroup = {
  /** The saved grouping's key: the question id, or "<id>_other" for its "Other" answers. */
  key: string;
  q: Question;
  other: boolean;
  /** The answer field grouped: the question id, or "<id>_other". */
  field: string;
  reply: AiThemesReply;
  /** Theme names, made unique, in the AI's order; `themes[i]` belongs to `names[i]`. */
  names: string[];
  themes: SavedTheme[];
  /** Response uid to theme name. */
  of: ReadonlyMap<string, string>;
};

/** Every saved grouping for these questions, in question order (a question's own answers first, then "Other"). */
export function themeGroups(def: FormDefinition, saved: Record<string, AiThemesReply>): ThemeGroup[] {
  const out: ThemeGroup[] = [];
  for (const q of def.questions) {
    for (const other of [false, true]) {
      const key = other ? `${q.id}_other` : q.id, reply = saved[key];
      if (!reply || !reply.themes.length) continue;
      if (other ? !q.other : q.type !== "text") continue;
      const seen = new Map<string, number>(), names: string[] = [], of = new Map<string, string>();
      for (const t of reply.themes) {
        const base = t.name.trim() || "Unnamed theme", n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const name = n > 1 ? `${base} (${n})` : base;
        names.push(name);
        for (const uid of t.uids) if (!of.has(uid)) of.set(uid, name);
      }
      out.push({ key, q, other, field: key, reply, names, themes: reply.themes, of });
    }
  }
  return out;
}

/** Did this person write an answer in the grouped field? */
export const wrote = (g: ThemeGroup, a: Record<string, unknown>): boolean => { const v = a[g.field]; return typeof v === "string" && v.trim() !== ""; };
/** The person's theme, NOT_THEMED when they wrote an answer in no theme, null when they wrote nothing. */
export function themeOf(g: ThemeGroup, uid: string, a: Record<string, unknown>): string | null {
  return wrote(g, a) ? (g.of.get(uid) ?? NOT_THEMED) : null;
}
