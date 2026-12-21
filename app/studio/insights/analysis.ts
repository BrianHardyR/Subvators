// The analysis behind "Break down by", "What's related" and Models: which questions can be compared,
// the right test for each pair, and the finding in one plain sentence. No page code.
import type { Question } from "../../../shared/form.js";
import type { ResponseRow, SavedModel } from "../../../shared/api/insights.js";
import * as S from "./stats.js";
import type { Dashboard, Entry, Row } from "./engine.js";
import { answerLabels, answerOrder, short } from "./labels.js";
import { NOT_THEMED, themeOf } from "./themes.js";

export type Var = {
  id: string; q?: Question; label: string; kind: "category" | "number";
  /** Its short name in the "What's related" grid ("Q4", "Q4 themes"). */
  num?: string;
  /** The id of its card on the Questions page. */
  anchor?: string;
  /** Categories with a natural order (scales, age groups). */
  ordinal?: boolean;
  order?: string[];
  labels?: Record<string, string>;
  get: (r: ResponseRow) => string | number | null;
};
export type PairDetail = {
  cell?: { group: string; answer: string; inGroup: number; overall: number; res: number };
  high?: { k: string; m: number; n: number }; low?: { k: string; m: number; n: number }; groups?: number; cat?: Var; num?: Var;
};
export type Pair = S.TestResult & { a: Var; b: Var; detail: PairDetail; q?: number };

/** Every question that can be compared, the saved AI themes, the interview language and the enumerator. */
export function buildVars(dash: Dashboard): Var[] {
  const { D, def } = dash, vars: Var[] = [];
  def.questions.forEach((q, i) => {
    const num = `Q${i + 1}`, anchor = `q-${q.id}`;
    if (q.type === "one" || q.type === "scale") {
      vars.push({ id: q.id, q, num, anchor, label: dash.label(q.text), kind: "category", ordinal: q.type === "scale" || q.role === "age", order: answerOrder(q), labels: answerLabels(def, q),
        get: (r) => { const a = r.a[q.id]; return a == null || a === "" || Array.isArray(a) ? null : String(a); } });
    } else if (q.type === "score" || q.type === "number") {
      // A rating whose range changed between versions (all versions shown) isn't one scale: leave it out
      // of breakdowns, "What's related" and models until a single version is picked.
      if (!(q.type === "score" && D.allVersions && D.ratingRanges[q.id])) {
        vars.push({ id: q.id, q, num, anchor, label: dash.label(q.text), kind: "number", get: (r) => { const a = r.a[q.id]; return typeof a === "number" && isFinite(a) ? a : null; } });
      }
    }
    // A saved AI grouping compares like a one-answer question. People in no theme are left out of tests.
    for (const g of dash.themes) {
      if (g.q !== q) continue;
      const labels: Record<string, string> = {};
      for (const n of g.names) labels[n] = n;
      vars.push({
        id: `themes:${g.key}`, num: `${num} ${g.other ? "“Other” themes" : "themes"}`, anchor: g.other ? `themes-${g.key}` : anchor,
        label: `${g.other ? "Themes in “Other”" : "Themes"}: ${dash.label(q.text)}`, kind: "category", order: g.names, labels,
        get: (r) => { const t = themeOf(g, r.uid, r.a); return t === NOT_THEMED ? null : t; },
      });
    }
  });
  if (def.languages.length > 1) vars.push({ id: "_lang", label: "Interview language", kind: "category", order: def.languages, labels: def.languageNames ?? {}, get: (r) => r.lang || null });
  if (D.form.mode === "interviewer") {
    const names: Record<string, string> = {};
    for (const r of D.responses) if (r.e) names[r.e] = r.e;
    vars.push({ id: "_enum", label: "Enumerator", kind: "category", order: Object.keys(names).sort(), labels: names, get: (r) => r.e || null });
  }
  return vars;
}

export const labelOf = (v: Var | undefined, k: string | number): string => v?.labels?.[k] ?? String(k);
export const fmtP = (p: number): string => (p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`);
export const bareP = (p: number): string => fmtP(p).replace(/^p /, "");
const avg = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

export function levelsIn(v: Var, recs: ResponseRow[]): { keys: string[]; counts: Record<string, number> } {
  const seen: Record<string, number> = {};
  for (const r of recs) { const k = v.get(r); if (k != null) seen[k] = (seen[k] ?? 0) + 1; }
  const ks = (v.order ?? []).filter((k) => seen[k]);
  for (const k of Object.keys(seen)) if (!ks.includes(k)) ks.push(k);
  return { keys: ks, counts: seen };
}

/** One test between two variables, or null when too few answered both. */
export function pairTest(a: Var, b: Var, recs: ResponseRow[]): Pair | null {
  const pairs = recs.map((r) => [a.get(r), b.get(r)] as const).filter((p): p is readonly [string | number, string | number] => p[0] != null && p[1] != null);
  if (pairs.length < S.settings().minN) return null;
  let t: S.TestResult | null = null, detail: PairDetail = {};
  const idx = (v: Var, k: string | number): number => (v.order ?? []).indexOf(String(k));
  if (a.kind === "category" && b.kind === "category") {
    if (a.ordinal && b.ordinal) t = S.spearman(pairs.map((p) => idx(a, p[0])), pairs.map((p) => idx(b, p[1])));
    else {
      const la = uniq(pairs.map((p) => String(p[0]))), lb = uniq(pairs.map((p) => String(p[1])));
      const table = la.map(() => lb.map(() => 0));
      for (const p of pairs) { const row = table[la.indexOf(String(p[0]))]; if (row) row[lb.indexOf(String(p[1]))]! += 1; }
      t = S.chiSquare(table);
      if (t) detail = biggestCell(a, b, la, lb, table);
    }
  } else if (a.kind === "number" && b.kind === "number") {
    t = S.spearman(pairs.map((p) => Number(p[0])), pairs.map((p) => Number(p[1])));
  } else {
    const cat = a.kind === "category" ? a : b, num = cat === a ? b : a, ci = cat === a ? 0 : 1;
    if (cat.ordinal) t = S.spearman(pairs.map((p) => idx(cat, p[ci] as string)), pairs.map((p) => Number(p[1 - ci])));
    else {
      const groups: Record<string, number[]> = {};
      for (const p of pairs) (groups[String(p[ci])] ??= []).push(Number(p[1 - ci]));
      const keys = Object.keys(groups).filter((k) => (groups[k]?.length ?? 0) >= 3);
      t = S.kruskal(keys.map((k) => groups[k] ?? []));
      if (t) {
        const means = keys.map((k) => ({ k, m: avg(groups[k] ?? []), n: groups[k]?.length ?? 0 })).sort((x, y) => y.m - x.m);
        detail = { high: means[0], low: means.at(-1), groups: means.length, cat, num } as PairDetail;
      }
    }
  }
  if (!t || isNaN(t.p)) return null;
  return { ...t, a, b, detail };
}

/** The cell furthest above what independence predicts, to describe a chi-square result in words. */
function biggestCell(a: Var, b: Var, la: string[], lb: string[], table: number[][]): PairDetail {
  const rs = table.map((r) => r.reduce((s, v) => s + v, 0));
  const cs = lb.map((_, j) => table.reduce((s, r) => s + (r[j] ?? 0), 0));
  const n = rs.reduce((s, v) => s + v, 0);
  let best: PairDetail["cell"];
  table.forEach((r, i) => {
    const ri = rs[i] ?? 0;
    if (ri < 10) return;
    r.forEach((v, j) => {
      const e = (ri * (cs[j] ?? 0)) / n, res = (v - e) / Math.sqrt(e);
      if (!best || res > best.res) best = { res, group: labelOf(a, la[i] ?? ""), answer: labelOf(b, lb[j] ?? ""), inGroup: v / ri, overall: (cs[j] ?? 0) / n };
    });
  });
  return best ? { cell: best } : {};
}

function times(r: number): string {
  const h = Math.round(r * 2) / 2;
  return h === 1.5 ? "one and a half times" : h === 2 ? "twice" : `${h % 1 ? h.toFixed(1) : String(h)} times`;
}
/**
 * The finding in one sentence, built only from the test's own numbers and the questions' labels.
 * Every answer is named with its question so the sentence stands on its own.
 */
export function finding(t: Pair): string {
  const d = t.detail, pc = (x: number): string => `${Math.round(x * 100)}%`, Q = (v: Var): string => `“${short(v.label, 48)}”`;
  if (t.test === "chi-square" && d.cell) {
    const c = d.cell, ratio = c.overall > 0 ? c.inGroup / c.overall : 0;
    const how = ratio >= 1.25 ? `about ${times(ratio)} as likely as average` : "more likely than average";
    return `Respondents who answered “${short(c.group, 40)}” to ${Q(t.a)} were ${how} to answer “${short(c.answer, 40)}” to ${Q(t.b)} (${pc(c.inGroup)} vs ${pc(c.overall)} overall).`;
  }
  if (t.test === "Kruskal-Wallis" && d.high && d.low && d.cat && d.num) {
    const hi = `“${short(labelOf(d.cat, d.high.k), 40)}”`, lo = `“${short(labelOf(d.cat, d.low.k), 40)}”`;
    return d.groups === 2
      ? `Respondents who answered ${hi} to ${Q(d.cat)} had a higher mean for ${Q(d.num)} than those who answered ${lo}: ${d.high.m.toFixed(1)} against ${d.low.m.toFixed(1)}.`
      : `Respondents who answered ${hi} to ${Q(d.cat)} had the highest mean for ${Q(d.num)} (${d.high.m.toFixed(1)}), and those who answered ${lo} the lowest (${d.low.m.toFixed(1)}).`;
  }
  if (t.test === "Spearman") return `Respondents who gave higher answers to ${Q(t.a)} tended to give ${(t.rho ?? 0) > 0 ? "higher" : "lower"} answers to ${Q(t.b)}.`;
  return `The answers to ${Q(t.a)} and ${Q(t.b)} are associated.`;
}

// ---------- "Break down by" ----------
export type Crosstab = {
  lv: { keys: string[]; counts: Record<string, number> };
  head: { g: string; label: string; n: number }[];
  rows: { label: string; cells: { text: string; w?: string }[] }[];
  verdict: Pair | null; multi: boolean; more: boolean;
};
const median = (xs: number[]): number => {
  // The median of an even count is the average of the two middle answers.
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
/**
 * A chart's answers by the groups of `bv`, read from the chart's own entry so questions and AI themes
 * work alike: percentages of each group's answers, or the average and median for numbers, and the test
 * between the two (`own` is the chart's variable). Null when there is nothing to break down.
 */
export function crosstab(e: Entry, rows: Row[], bv: Var, own: Var | undefined): Crosstab | null {
  if (e.chart === "none" || bv.id === e.varId) return null;
  if (e.kind === "score" && !own) return null; // range changed between versions: see the card's note
  const recs = rows.map((d) => d.r), lv = levelsIn(bv, recs), groups = lv.keys.slice(0, 8);
  const byGroup = new Map<string, Row[]>(groups.map((g) => [g, []]));
  for (const d of rows) { const g = bv.get(d.r); if (g != null && e.answered(d)) byGroup.get(String(g))?.push(d); }
  const inGroup = (g: string): Row[] => byGroup.get(g) ?? [];
  const head = groups.map((g) => ({ g, label: short(labelOf(bv, g), 18), n: inGroup(g).length }));
  const num = e.numberOf;
  const table: Crosstab["rows"] = num
    ? (["Average", "Median"] as const).map((what) => ({
      label: what,
      cells: groups.map((g) => {
        const xs = inGroup(g).map(num).filter((x) => Number.isFinite(x));
        if (!xs.length) return { text: "–" };
        const v = what === "Average" ? avg(xs) : median(xs);
        return { text: what === "Average" || !Number.isInteger(v) ? v.toFixed(1) : String(v) };
      }),
    }))
    : e.keys.map((k) => ({
      label: short(e.labels[k] ?? String(k), 40),
      cells: groups.map((g) => {
        const base = inGroup(g);
        const hit = base.filter((d) => { const a = e.keysOf(d); return Array.isArray(a) ? a.includes(k) : a === k; }).length;
        const pc = base.length ? Math.round((hit / base.length) * 100) : 0;
        return { text: base.length ? `${pc}%` : "–", w: `${pc}%` };
      }),
    }));
  const multi = e.kind === "answers" && e.q?.type === "many";
  return { lv, head, rows: table, verdict: !multi && own ? pairTest(bv, own, recs) : null, multi, more: lv.keys.length > groups.length };
}

/** Where a link sits on one none-to-strong scale shared by every test (0 = none, 1 = at or past "max"). */
export function position(t: Pair): number {
  const c = S.effectCuts(t), e = Math.abs(t.test === "Spearman" ? (t.rho ?? 0) : t.effect), stops = [0, ...c];
  for (let i = 1; i < stops.length; i++) { const hi = stops[i] ?? 1, lo = stops[i - 1] ?? 0; if (e < hi) return (i - 1 + (e - lo) / (hi - lo)) / 4; }
  return 1;
}
export const effectValue = (t: Pair): number => (t.test === "Spearman" ? (t.rho ?? 0) : t.effect);
export type PairKind = "pos" | "neg" | "grp";
export const kindOf = (t: Pair): PairKind => (t.test === "Spearman" ? ((t.rho ?? 0) > 0 ? "pos" : "neg") : "grp");
/** What kind of link a pair is, in words: shown on its card and in search. */
export function kindText(t: Pair): string {
  const k = kindOf(t);
  return k === "pos" ? "Positive correlation" : k === "neg" ? "Negative correlation" : t.test === "chi-square" ? "Association" : "Difference between groups";
}

/** Every pair of comparable questions, tested and corrected for multiple comparisons. */
export function related(vars: Var[], recs: ResponseRow[]): { tests: Pair[]; found: Pair[]; cands: Var[] } {
  const cands = vars.filter((v) => v.kind === "number" || (v.order ?? []).length <= 15);
  const tests: Pair[] = [];
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
    const a = cands[i] as Var, b = cands[j] as Var;
    if (a.id.startsWith("_") && b.id.startsWith("_")) continue;
    const t = pairTest(a, b, recs);
    if (t) tests.push(t);
  }
  const qs = S.bh(tests.map((t) => t.p));
  tests.forEach((t, k) => { t.q = qs[k] ?? 1; });
  const found = tests.filter((t) => (t.q ?? 1) < S.alpha() && S.effectLabel(t) !== "negligible").sort((a, b) => (a.q ?? 1) - (b.q ?? 1) || b.effect - a.effect);
  return { tests, found, cands };
}

// ---------- models ----------
export type ModelRow = { question: string; answer: string | null; reference: string | null; estimate: number; low: number; high: number; p: number; count: number | null; reading: string };
export type ModelResult = {
  fit: S.Fit; design: S.Design; warnings: string[]; outcomeText: string; fitText: string; rows: ModelRow[];
};

/** A saved model names a question this view can't use: which, and why. Null when it can run. */
export function unusable(m: SavedModel, vars: Var[], dash: Dashboard): string | null {
  const ids = [m.outcome.id, ...m.predictors.map((p) => p.id)];
  const gone = ids.filter((id) => id && !vars.some((v) => v.id === id));
  if (!gone.length) return null;
  const nameOf = (id: string): string => {
    const theme = id.startsWith("themes:"), qid = theme ? id.slice(7).replace(/_other$/, "") : id;
    const q = dash.def.questions.find((x) => x.id === qid), text = q ? dash.label(q.text) : qid;
    return theme ? `Themes: ${text}` : text;
  };
  const names = gone.map(nameOf);
  const why = gone.some((id) => id.startsWith("themes:"))
    ? ": its AI themes aren't saved for these answers (another version, or Live and Test differ). Group the answers into themes here to use it."
    : dash.D.allVersions && gone.some((id) => dash.D.ratingRanges[id])
      ? ": its rating range changed between versions. Pick one version above to run this model."
      : ": it isn't in this version of the form.";
  return `“${short(names.join("”, “"), 120)}” can't be used here${why}`;
}

/** Fits a model on the respondents matching the filters. Throws an Error with a plain message when it can't. */
export function runModel(m: SavedModel, vars: Var[], recs: ResponseRow[]): ModelResult {
  const byId = new Map(vars.map((v) => [v.id, v]));
  if (!m.outcome.id) throw new Error("Choose what to predict.");
  if (m.outcome.kind === "binary" && !m.outcome.yes.length) throw new Error("Tick which answers count as the outcome happening.");
  if (!m.predictors.length) throw new Error("Tick at least one question to look at.");
  const answers = recs.map((r) => Object.fromEntries(vars.map((v) => [v.id, v.get(r)])));
  const d = S.design(answers, m.outcome, m.predictors), warnings: string[] = [];
  if (d.n < 30) throw new Error(`Only ${d.n} respondents answered all of these questions. A model needs at least 30.`);
  if (m.outcome.kind === "binary") {
    const yes = d.y.reduce((s, v) => s + v, 0);
    if (!yes || yes === d.n) throw new Error("Everyone in these respondents gave the same outcome, so there is nothing to explain.");
    const epv = Math.min(yes, d.n - yes) / (d.cols.length - 1);
    if (epv < 10) warnings.push(`Few respondents for this many predictors (${Math.round(epv)} per predictor; 10 or more is safer). Results may be unstable.`);
  } else if (d.n < 10 * (d.cols.length - 1)) warnings.push("Few respondents for this many predictors. Results may be unstable.");
  for (const c of d.cols) if (c.count != null && c.count < 10 && c.pred && c.level != null) warnings.push(`Only ${c.count} respondents answered “${labelOf(byId.get(c.pred), c.level)}” to “${short(byId.get(c.pred)?.label ?? c.pred, 50)}”, so its estimate is rough.`);
  const fit = m.outcome.kind === "binary" ? S.logistic(d.X, d.y) : S.ols(d.X, d.y);
  if (fit.warnings.includes("separation")) warnings.push("One answer predicts the outcome almost perfectly, so some estimates are unreliable. Try removing that question or combining answers.");
  const logit = fit.kind === "logistic", ov = byId.get(m.outcome.id);
  const outcomeText = m.outcome.kind === "binary" ? `“${ov?.label ?? m.outcome.id}” is ${m.outcome.yes.map((k) => labelOf(ov, k)).join(" or ")}` : `“${ov?.label ?? m.outcome.id}”`;
  const rows: ModelRow[] = [];
  d.cols.forEach((c, i) => {
    if (!c.pred) return;
    const v = byId.get(c.pred), b = fit.coef[i] ?? 0, lo0 = fit.lo[i] ?? 0, hi0 = fit.hi[i] ?? 0, p = fit.p[i] ?? 1;
    const est = logit ? Math.exp(b) : b, lo = logit ? Math.exp(lo0) : lo0, hi = logit ? Math.exp(hi0) : hi0;
    rows.push({
      question: v?.label ?? c.pred, answer: c.level != null ? labelOf(v, c.level) : null, reference: c.level != null ? labelOf(v, d.refs[c.pred] ?? "") : null,
      estimate: +est.toFixed(4), low: +lo.toFixed(4), high: +hi.toFixed(4), p: +p.toPrecision(3), count: c.count ?? null,
      reading: logit ? (est >= 1 ? `${est.toFixed(1)}× the odds` : `odds ×${est.toFixed(2)}`) : `${est >= 0 ? "+" : ""}${est.toFixed(2)}`,
    });
  });
  const fitText = logit
    ? `McFadden pseudo R² ${fit.pseudoR2.toFixed(3)} · likelihood-ratio test ${fmtP(fit.lrP)}`
    : `R² ${fit.r2.toFixed(3)} (adjusted ${fit.adjR2.toFixed(3)}) · whole model ${fmtP(fit.fP)}`;
  return { fit, design: d, warnings, outcomeText, fitText, rows };
}
