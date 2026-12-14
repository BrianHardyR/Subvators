// Statistics for Insights: plain functions, no page code, so they run in the browser and in tests.
// Results are checked against scipy and statsmodels in tests/surveys-stats.test.ts.
import type { AnalysisValues } from "../../../shared/api/insights.js";

// ---------- distributions ----------
function lgamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5, ser = 1.000000000190015;
  tmp -= (x + 0.5) * Math.log(tmp);
  for (const cj of c) ser += cj / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
/** Regularized upper incomplete gamma Q(a, x). */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const gln = lgamma(a);
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = 1 / a;
    for (let i = 0; i < 1000; i++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-15) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}
export function chi2Sf(x: number, df: number): number { return df > 0 ? Math.max(0, Math.min(1, gammaQ(df / 2, x / 2))) : NaN; }

/** Regularized incomplete beta I_x(a, b). */
function betacf(a: number, b: number, x: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 1000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}
function ibeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
/** Two-sided p-value for a t statistic. */
export function tP(t: number, df: number): number { return ibeta(df / (df + t * t), df / 2, 0.5); }
/** Standard normal upper tail: erfc with relative error below 1.2e-7. */
function normSf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.5 * x);
  const r = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  const upper = r / 2;
  return z >= 0 ? upper : 1 - upper;
}
export function normP(z: number): number { return Math.min(1, 2 * normSf(Math.abs(z))); }

// ---------- tests ----------
export type TestName = "chi-square" | "Spearman" | "Kruskal-Wallis";
export type TestResult = {
  test: TestName; stat: number; df: number; p: number; n: number; effect: number;
  effectName: "Cramér's V" | "Spearman's rho" | "epsilon-squared";
  /** Chi-square: the table's smaller side minus one. */
  k?: number;
  /** Chi-square: more than a fifth of the cells expect fewer than 5. */
  lowExpected?: boolean;
  /** Spearman: the signed coefficient. */
  rho?: number;
};

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** Pearson chi-square test of independence (no continuity correction) with Cramér's V. */
export function chiSquare(table: number[][]): TestResult | null {
  let rows = table.filter((r) => r.some((v) => v > 0));
  const first = rows[0];
  if (!first) return null;
  const keepCols = first.map((_, j) => rows.some((r) => (r[j] ?? 0) > 0));
  rows = rows.map((r) => r.filter((_, j) => keepCols[j]));
  const R = rows.length, C = rows[0]?.length ?? 0;
  if (R < 2 || C < 2) return null;
  const rs = rows.map(sum);
  const cs = Array.from({ length: C }, (_, j) => sum(rows.map((r) => r[j] ?? 0)));
  const n = sum(rs);
  let chi2 = 0, small = 0;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
    const e = ((rs[i] ?? 0) * (cs[j] ?? 0)) / n;
    if (e < 5) small++;
    const o = rows[i]?.[j] ?? 0;
    chi2 += ((o - e) * (o - e)) / e;
  }
  const df = (R - 1) * (C - 1);
  return { test: "chi-square", stat: chi2, df, p: chi2Sf(chi2, df), n, effect: Math.sqrt(chi2 / (n * (Math.min(R, C) - 1))), effectName: "Cramér's V", k: Math.min(R, C) - 1, lowExpected: small / (R * C) > 0.2 };
}

/** Average ranks, ties sharing the mean of their positions (1-based). */
export function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(v.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]?.[0] === idx[i]?.[0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]?.[1] ?? 0] = avg;
    i = j + 1;
  }
  return r;
}
function pearson(x: number[], y: number[]): number {
  const n = x.length;
  let mx = 0, my = 0, sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { mx += x[i] ?? 0; my += y[i] ?? 0; }
  mx /= n; my /= n;
  for (let i = 0; i < n; i++) { const dx = (x[i] ?? 0) - mx, dy = (y[i] ?? 0) - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}
/** Spearman rank correlation, p-value from the t approximation (as scipy does). */
export function spearman(x: number[], y: number[]): TestResult | null {
  const n = x.length;
  if (n < 4) return null;
  const rho = pearson(ranks(x), ranks(y));
  if (isNaN(rho)) return null;
  const p = Math.abs(rho) >= 1 ? 0 : tP(rho * Math.sqrt((n - 2) / (1 - rho * rho)), n - 2);
  return { test: "Spearman", stat: rho, df: n - 2, p, n, effect: Math.abs(rho), rho, effectName: "Spearman's rho" };
}
/** Kruskal-Wallis H test with tie correction; epsilon-squared as the effect size. */
export function kruskal(input: number[][]): TestResult | null {
  const groups = input.filter((g) => g.length > 0);
  if (groups.length < 2) return null;
  const all: [number, number][] = [];
  groups.forEach((g, gi) => { for (const v of g) all.push([v, gi]); });
  const n = all.length;
  const r = ranks(all.map((a) => a[0]));
  const sums = groups.map(() => 0);
  for (let i = 0; i < n; i++) { const g = all[i]?.[1] ?? 0; sums[g] = (sums[g] ?? 0) + (r[i] ?? 0); }
  let h = 0;
  groups.forEach((g, gi) => { const s = sums[gi] ?? 0; h += (s * s) / g.length; });
  h = (12 / (n * (n + 1))) * h - 3 * (n + 1);
  const counts = new Map<number, number>();
  for (const a of all) counts.set(a[0], (counts.get(a[0]) ?? 0) + 1);
  let ties = 0;
  for (const t of counts.values()) ties += t * t * t - t;
  const corr = 1 - ties / (n * n * n - n);
  if (corr <= 0) return null;
  h /= corr;
  const df = groups.length - 1;
  return { test: "Kruskal-Wallis", stat: h, df, p: chi2Sf(h, df), n, effect: h / (n - 1), effectName: "epsilon-squared" };
}

/** Benjamini-Hochberg adjusted p-values (q-values), in the input order. */
export function bh(ps: number[]): number[] {
  const m = ps.length, order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const q = new Array<number>(m);
  let prev = 1;
  for (let k = m - 1; k >= 0; k--) { const [p, i] = order[k] ?? [1, 0]; prev = Math.min(prev, (p * m) / (k + 1)); q[i] = prev; }
  return q;
}

// ---------- regression ----------
/** Thrown when the predictors can't be separated or there are too few answers. */
export class ModelError extends Error {
  readonly code: "collinear" | "small";
  constructor(message: string, code: "collinear" | "small") { super(message); this.code = code; }
}
type Matrix = number[][];
const cell = (M: Matrix, i: number, j: number): number => M[i]?.[j] ?? 0;
function invert(A: Matrix): Matrix {
  const n = A.length;
  const M: Matrix = A.map((r, i) => r.concat(A.map((_, j) => (i === j ? 1 : 0))));
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(cell(M, r, c)) > Math.abs(cell(M, piv, c))) piv = r;
    if (Math.abs(cell(M, piv, c)) < 1e-10) throw new ModelError("Some predictors carry the same information, so the model can't separate them. Remove one of them.", "collinear");
    const t = M[c] as number[]; M[c] = M[piv] as number[]; M[piv] = t;
    const row = M[c] as number[], d = row[c] ?? 1;
    for (let j = 0; j < 2 * n; j++) row[j] = (row[j] ?? 0) / d;
    for (let r = 0; r < n; r++) if (r !== c) {
      const other = M[r] as number[], f = other[c] ?? 0;
      if (f) for (let j = 0; j < 2 * n; j++) other[j] = (other[j] ?? 0) - f * (row[j] ?? 0);
    }
  }
  return M.map((r) => r.slice(n));
}
function xtwx(X: Matrix, w?: number[]): Matrix {
  const k = X[0]?.length ?? 0;
  const A: Matrix = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  X.forEach((x, r) => {
    const wr = w ? (w[r] ?? 0) : 1;
    for (let i = 0; i < k; i++) {
      const v = (x[i] ?? 0) * wr;
      if (v) { const Ai = A[i] as number[]; for (let j = i; j < k; j++) Ai[j] = (Ai[j] ?? 0) + v * (x[j] ?? 0); }
    }
  });
  for (let i = 0; i < k; i++) for (let j = 0; j < i; j++) (A[i] as number[])[j] = cell(A, j, i);
  return A;
}
const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);
const mulVec = (A: Matrix, v: number[]): number[] => A.map((r) => dot(r, v));

export type Fit = {
  kind: "logistic" | "linear"; n: number; coef: number[]; se: number[]; p: number[]; lo: number[]; hi: number[]; warnings: string[];
  /** Logistic only. */
  ll: number; ll0: number; pseudoR2: number; lrStat: number; lrP: number; iterations: number; z: number[];
  /** Linear only. */
  t: number[]; r2: number; adjR2: number; fStat: number; fP: number; df: number;
};

/** Logistic regression by iteratively reweighted least squares. X includes the intercept column. */
export function logistic(X: Matrix, y: number[]): Fit {
  const n = X.length, k = X[0]?.length ?? 0, warnings: string[] = [];
  let b = new Array<number>(k).fill(0), cov: Matrix = [], it: number;
  for (it = 0; it < 100; it++) {
    const w = new Array<number>(n), z = new Array<number>(n);
    for (let r = 0; r < n; r++) {
      const eta = dot(X[r] ?? [], b);
      let p = 1 / (1 + Math.exp(-eta)); p = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
      w[r] = p * (1 - p); z[r] = eta + ((y[r] ?? 0) - p) / (w[r] ?? 1);
    }
    cov = invert(xtwx(X, w));
    const rhs = new Array<number>(k).fill(0);
    for (let r = 0; r < n; r++) for (let i = 0; i < k; i++) rhs[i] = (rhs[i] ?? 0) + cell(X, r, i) * (w[r] ?? 0) * (z[r] ?? 0);
    const nb = mulVec(cov, rhs), change = Math.max(...nb.map((v, i) => Math.abs(v - (b[i] ?? 0))));
    b = nb;
    if (change < 1e-10) break;
  }
  if (it >= 100 || b.some((v) => Math.abs(v) > 15)) warnings.push("separation");
  const w2: number[] = [], ybar = sum(y) / n;
  let ll = 0;
  for (let r = 0; r < n; r++) {
    let p = 1 / (1 + Math.exp(-dot(X[r] ?? [], b)));
    p = Math.min(Math.max(p, 1e-15), 1 - 1e-15); w2.push(p * (1 - p));
    ll += y[r] ? Math.log(p) : Math.log(1 - p);
  }
  cov = invert(xtwx(X, w2));
  const ll0 = n * (ybar * Math.log(ybar) + (1 - ybar) * Math.log(1 - ybar));
  const se = cov.map((r, i) => Math.sqrt(r[i] ?? 0));
  const lr = 2 * (ll - ll0);
  const sei = (i: number): number => se[i] ?? 1;
  return {
    kind: "logistic", n, coef: b, se,
    z: b.map((v, i) => v / sei(i)),
    p: b.map((v, i) => normP(v / sei(i))),
    lo: b.map((v, i) => v - 1.959964 * sei(i)),
    hi: b.map((v, i) => v + 1.959964 * sei(i)),
    ll, ll0, pseudoR2: 1 - ll / ll0, lrStat: lr, lrP: chi2Sf(lr, k - 1), warnings, iterations: it + 1,
    t: [], r2: NaN, adjR2: NaN, fStat: NaN, fP: NaN, df: NaN,
  };
}

/** Ordinary least squares. X includes the intercept column. */
export function ols(X: Matrix, y: number[]): Fit {
  const n = X.length, k = X[0]?.length ?? 0;
  if (n <= k) throw new ModelError("Not enough answers for this many predictors.", "small");
  const inv = invert(xtwx(X)), xty = new Array<number>(k).fill(0);
  for (let r = 0; r < n; r++) for (let i = 0; i < k; i++) xty[i] = (xty[i] ?? 0) + cell(X, r, i) * (y[r] ?? 0);
  const b = mulVec(inv, xty), ybar = sum(y) / n;
  let ssr = 0, sst = 0;
  for (let r = 0; r < n; r++) { const f = dot(X[r] ?? [], b), yr = y[r] ?? 0; ssr += (yr - f) * (yr - f); sst += (yr - ybar) * (yr - ybar); }
  const df = n - k, s2 = ssr / df, se = inv.map((row, j) => Math.sqrt((row[j] ?? 0) * s2));
  const r2 = sst ? 1 - ssr / sst : 0, fStat = k > 1 ? (sst - ssr) / (k - 1) / s2 : NaN;
  const crit = tCrit(df), sej = (j: number): number => se[j] ?? 1;
  return {
    kind: "linear", n, coef: b, se,
    t: b.map((v, j) => v / sej(j)),
    p: b.map((v, j) => tP(v / sej(j), df)),
    lo: b.map((v, j) => v - crit * sej(j)),
    hi: b.map((v, j) => v + crit * sej(j)),
    r2, adjR2: 1 - ((1 - r2) * (n - 1)) / df, fStat, fP: k > 1 ? ibeta(df / (df + (k - 1) * fStat), df / 2, (k - 1) / 2) : NaN, df, warnings: [],
    ll: NaN, ll0: NaN, pseudoR2: NaN, lrStat: NaN, lrP: NaN, iterations: 0, z: [],
  };
}
/** Two-sided 95% critical value of t, by bisection on tP. */
function tCrit(df: number): number {
  let lo = 0, hi = 50;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (tP(mid, df) > 0.05) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

export type Outcome = { id: string; kind: "binary"; yes: string[] } | { id: string; kind: "number" };
export type Predictor = { id: string; kind: "category" | "number" };
export type DesignColumn = { name: string; pred?: string; level?: string; count?: number };
export type Design = { X: Matrix; y: number[]; cols: DesignColumn[]; refs: Record<string, string>; n: number; dropped: number };
export type AnswerRecord = Record<string, unknown>;

/**
 * A model's design matrix from answer records. Categories use the most common answer as the
 * reference. Rows missing any value are left out.
 */
export function design(answers: AnswerRecord[], outcome: Outcome, predictors: Predictor[]): Design {
  const ok = (v: unknown, kind: "number" | "category"): boolean => (kind === "number" ? typeof v === "number" && isFinite(v) : v != null && v !== "" && !Array.isArray(v));
  const used = answers.filter((a) => ok(a[outcome.id], outcome.kind === "number" ? "number" : "category") && predictors.every((p) => ok(a[p.id], p.kind)));
  const cols: DesignColumn[] = [{ name: "(intercept)" }], refs: Record<string, string> = {};
  for (const p of predictors) {
    if (p.kind === "number") { cols.push({ pred: p.id, name: p.id }); continue; }
    const counts: Record<string, number> = {};
    for (const a of used) { const k = String(a[p.id]); counts[k] = (counts[k] ?? 0) + 1; }
    const levels = Object.keys(counts).sort((x, y) => (counts[y] ?? 0) - (counts[x] ?? 0) || (x < y ? -1 : 1));
    refs[p.id] = levels[0] ?? "";
    for (const lv of levels.slice(1)) cols.push({ pred: p.id, level: lv, name: `${p.id}=${lv}`, count: counts[lv] ?? 0 });
  }
  const X = used.map((a) => cols.map((c) => {
    if (!c.pred) return 1;
    if (c.level == null) return Number(a[c.pred]);
    return String(a[c.pred]) === c.level ? 1 : 0;
  }));
  const y = used.map((a) => (outcome.kind === "number" ? Number(a[outcome.id]) : outcome.yes.includes(String(a[outcome.id])) ? 1 : 0));
  return { X, y, cols, refs, n: used.length, dropped: answers.length - used.length };
}

// ---------- labels ----------
// Analysis values. Defaults are Cohen's effect-size conventions and the usual significance levels;
// a form's team can change them (saved per form, applied with configure()). Every label reads these.
export const DEFAULTS: AnalysisValues = { stars: [0.05, 0.01, 0.001], v: [0.1, 0.3, 0.5], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 20 };
const copy = (o: AnalysisValues): AnalysisValues => ({ stars: [...o.stars], v: [...o.v], rho: [...o.rho], eps: [...o.eps], minN: o.minN });
let cfg = copy(DEFAULTS);
export function configure(o: Partial<AnalysisValues> | null | undefined): AnalysisValues {
  cfg = copy({ ...DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null)) });
  return settings();
}
export const settings = (): AnalysisValues => copy(cfg);
export const defaults = (): AnalysisValues => copy(DEFAULTS);
export const alpha = (): number => cfg.stars[0] ?? 0.05;
const at3 = (xs: number[], i: number): number => xs[i] ?? 0;
/**
 * Effect-size cut-offs (weak, moderate, strong) plus the end of the display scale, per test.
 * Cramér's V cut-offs shrink with the table's smaller side, k = smaller side − 1: the two-group values over √k.
 */
export function effectCuts(t: Pick<TestResult, "test" | "k">): number[] {
  if (t.test === "chi-square") { const r = Math.sqrt(Math.max(1, t.k || 1)); return cfg.v.map((x) => x / r).concat(Math.min(1, ((at3(cfg.v, 2) / r) * 5) / 3)); }
  if (t.test === "Spearman") return cfg.rho.concat(Math.min(1, at3(cfg.rho, 2) * 1.6));
  return cfg.eps.concat(Math.min(1, (at3(cfg.eps, 2) * 15) / 7));
}
export type Strength = "negligible" | "weak" | "moderate" | "strong";
export function effectLabel(t: Pick<TestResult, "test" | "k" | "effect">): Strength {
  const e = Math.abs(t.effect), c = effectCuts(t);
  return e < at3(c, 0) ? "negligible" : e < at3(c, 1) ? "weak" : e < at3(c, 2) ? "moderate" : "strong";
}
export function stars(p: number): string { const s = cfg.stars; return p < at3(s, 2) ? "***" : p < at3(s, 1) ? "**" : p < at3(s, 0) ? "*" : ""; }
/** Plain reading of a p- or q-value, fixed per significance level. */
export function gloss(p: number): string { const s = cfg.stars; return p < at3(s, 2) ? "very unlikely to be chance" : p < at3(s, 1) ? "unlikely to be chance" : p < at3(s, 0) ? "probably not chance" : "could be chance"; }
