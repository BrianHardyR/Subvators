// The analysis Insights shows, as texts for search: "What's related" findings, saved models and AI themes.
// It runs the dashboard's own code (app/studio/insights) on the view a form opens with: real answers (test
// answers when a form has only those), the newest version with answers, no filters. So search finds what the
// team would see before filtering. Nothing about enumerators is indexed: findings and model lines that
// involve the enumerator are left out, as are theme examples (people's own words; their answers are indexed
// on their own, with consent).
import { Dashboard } from "../../app/studio/insights/engine.js";
import { buildVars, finding, kindText, related, runModel, unusable, type Var } from "../../app/studio/insights/analysis.js";
import * as S from "../../app/studio/insights/stats.js";
import type { InsightsData } from "../../shared/api/insights.js";
import type { SearchKind } from "../../shared/api/search.js";

export type AnalysisDoc = { id: string; kind: Extract<SearchKind, "finding" | "model" | "theme">; form: string; text: string; body: string; sub: string; test: 0 | 1 };

const MAX_FINDINGS = 40;
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);
/** Index ids: kind letter, form, then parts that may hold ":" (a theme var is "themes:q4"), encoded. */
export const analysisId = (kind: "r" | "m", form: string, ...parts: string[]): string => [kind, form, ...parts.map(encodeURIComponent)].join(":");
const nameOf = (v: Var): string => v.num ?? v.label;
const private_ = (v: Var | undefined): boolean => v?.id === "_enum";

export function analysisDocs(D: InsightsData): AnalysisDoc[] {
  if (!D.responses.length) return [];
  S.configure(D.analysis);
  const dash = new Dashboard(D), vars = buildVars(dash), form = D.form.id, test = D.test ? 1 : 0;
  const title = clip(D.form.title || form, 80), recs = D.responses;
  const docs: AnalysisDoc[] = [];

  // Findings: the clear links, as the sentence their card shows.
  for (const t of related(vars, recs).found.filter((t) => !private_(t.a) && !private_(t.b)).slice(0, MAX_FINDINGS)) {
    const text = finding(t);
    docs.push({ id: analysisId("r", form, t.a.id, t.b.id), kind: "finding", form, text: clip(text, 300), body: clip(text, 600),
      sub: `${nameOf(t.a)} × ${nameOf(t.b)} · ${kindText(t)} · ${title}`, test });
  }

  // Saved models: the name, what it predicts from what, and the lines that stand out.
  const byId = new Map(vars.map((v) => [v.id, v]));
  for (const m of D.models) {
    const outcome = byId.get(m.outcome.id), preds = m.predictors.map((p) => byId.get(p.id)).filter((v): v is Var => Boolean(v) && !private_(v));
    let lines = "";
    if (!unusable(m, vars, dash)) {
      try {
        const r = runModel(m, vars, recs);
        const clear = r.rows.filter((x) => x.p < S.alpha() && preds.some((v) => v.label === x.question));
        lines = clear.map((x) => `${x.answer ? `“${x.answer}” to ` : ""}“${x.question}”: ${x.reading}`).join("; ");
      } catch { /* too few answers: the model is still found by its name */ }
    }
    const body = `${m.name}. Predicts ${outcome ? `“${outcome.label}”` : "an outcome"} from ${preds.map((v) => `“${v.label}”`).join(", ") || "other questions"}.${lines ? ` Stands out: ${lines}.` : ""}`;
    docs.push({ id: analysisId("m", form, m.name), kind: "model", form, text: clip(m.name, 200), body: clip(body, 600),
      sub: `Model · ${outcome ? nameOf(outcome) : "?"} from ${preds.map(nameOf).join(", ") || "—"} · ${title}`, test });
  }

  // AI themes: each theme's name and what it means.
  D.definition.questions.forEach((q, i) => {
    for (const other of [false, true]) {
      const key = other ? `${q.id}_other` : q.id, saved = D.themes[key];
      if (!saved) continue;
      saved.themes.forEach((th, k) => {
        docs.push({ id: `t:${form}:${key}:${k}`, kind: "theme", form, text: clip(th.name, 200), body: clip(`${th.name}. ${th.description}`, 600),
          sub: `Q${i + 1} · ${other ? "AI theme in “Other”" : "AI theme"} · ${th.uids.length} ${th.uids.length === 1 ? "answer" : "answers"} · ${title}`, test });
      });
    }
  });
  return docs;
}
