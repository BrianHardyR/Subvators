// Insights statistics, checked against scipy 1.18 and statsmodels 0.15.
// tests/fixtures/stats-reference.json was made by running those libraries on the same data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../insights/stats.js";

const S = globalThis.SVStats;
const R = JSON.parse(readFileSync(new URL("./fixtures/stats-reference.json", import.meta.url)));
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test("chi-square and Cramér's V match scipy", () => {
  const r = S.chiSquare(R.chi.table);
  close(r.stat, R.chi.stat, 1e-9, "chi2"); close(r.p, R.chi.p, 1e-6, "p"); close(r.effect, R.chi.v, 1e-9, "V");
  assert.equal(r.df, R.chi.df);
});

test("Spearman matches scipy", () => {
  const r = S.spearman(R.sp.x, R.sp.y);
  close(r.rho, R.sp.rho, 1e-9, "rho"); close(r.p, R.sp.p, 1e-6, "p");
});

test("Kruskal-Wallis matches scipy", () => {
  const r = S.kruskal(R.kw.groups);
  close(r.stat, R.kw.stat, 1e-9, "H"); close(r.p, R.kw.p, 1e-6, "p");
});

test("Benjamini-Hochberg matches statsmodels", () => {
  S.bh(R.bh.p).forEach((q, i) => close(q, R.bh.q[i], 1e-12, "q" + i));
});

test("logistic regression matches statsmodels Logit", () => {
  const rows = R.logit.rows.map((r) => ({ ...r, fem: r.gender === "f" ? 1 : 0 }));
  const d = S.design(rows, { id: "y", kind: "binary", yes: ["yes"] }, [{ id: "age", kind: "category" }, { id: "fem", kind: "number" }, { id: "score", kind: "number" }]);
  assert.deepEqual(d.cols.map((c) => c.name), ["(intercept)", "age=25-34", "age=35+", "fem", "score"]);
  assert.equal(d.refs.age, "18-24");
  const m = S.logistic(d.X, d.y);
  m.coef.forEach((b, i) => close(b, R.logit.params[i], 1e-6, "b" + i));
  m.se.forEach((s, i) => close(s, R.logit.bse[i], 1e-5, "se" + i));
  m.p.forEach((p, i) => close(p, R.logit.p[i], 1e-5, "p" + i));
  close(m.ll, R.logit.llf, 1e-8, "llf"); close(m.pseudoR2, R.logit.prsq, 1e-7, "pseudo R2"); close(m.lrP, R.logit.llr_p, 1e-5, "LR p");
  assert.deepEqual(m.warnings, []);
});

test("linear regression matches statsmodels OLS", () => {
  const rows = R.logit.rows.map((r, i) => ({ ...r, fem: r.gender === "f" ? 1 : 0, out: R.ols.y[i] }));
  const d = S.design(rows, { id: "out", kind: "number" }, [{ id: "age", kind: "category" }, { id: "fem", kind: "number" }, { id: "score", kind: "number" }]);
  const m = S.ols(d.X, d.y);
  m.coef.forEach((b, i) => close(b, R.ols.params[i], 1e-9, "b" + i));
  m.se.forEach((s, i) => close(s, R.ols.bse[i], 1e-9, "se" + i));
  m.p.forEach((p, i) => close(p, R.ols.p[i], 1e-6, "p" + i));
  m.lo.forEach((v, i) => close(v, R.ols.ci[i][0], 1e-6, "ci lo" + i));
  close(m.r2, R.ols.r2, 1e-10, "R2"); close(m.adjR2, R.ols.adj, 1e-10, "adj R2"); close(m.fP, R.ols.fp, 1e-5, "F p");
});

test("rows with missing answers are left out, and duplicate predictors are explained", () => {
  const rows = [{ y: "a", g: "x" }, { y: "b", g: null }, { y: "a" }, { y: "b", g: "z" }, { y: "a", g: "z" }];
  const d = S.design(rows, { id: "y", kind: "binary", yes: ["a"] }, [{ id: "g", kind: "category" }]);
  assert.equal(d.n, 3); assert.equal(d.dropped, 2);
  const X = [[1, 1, 1], [1, 0, 0], [1, 1, 1], [1, 0, 0]];
  assert.throws(() => S.ols(X.concat([[1, 1, 1]]), [1, 2, 3, 4, 5]), /same information/);
});

test("effect-size labels follow Cohen's cut-offs, with Cramér's V scaled to the table size", () => {
  // Two groups (k = 1): 0.1 / 0.3 / 0.5
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.40, k: 1 }), "moderate");
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.50, k: 1 }), "strong");
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.09, k: 1 }), "negligible");
  // Smaller side of three (k = 2): 0.071 / 0.212 / 0.354
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.36, k: 2 }), "strong");
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.20, k: 2 }), "weak");
  // Five or more (k = 4): 0.05 / 0.15 / 0.25
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.26, k: 4 }), "strong");
  // The test result carries k, so a real table gets the right cut-offs
  assert.equal(S.chiSquare([[30, 10, 5], [10, 30, 5]]).k, 1);
  assert.equal(S.chiSquare([[10, 5, 5], [5, 10, 5], [5, 5, 10]]).k, 2);
  assert.equal(S.effectLabel({ test: "Spearman", effect: 0.37 }), "moderate");
  assert.equal(S.effectLabel({ test: "Kruskal-Wallis", effect: 0.27 }), "strong");
  assert.equal(S.effectLabel({ test: "Kruskal-Wallis", effect: 0.005 }), "negligible");
});

test("significance stars and plain readings are fixed per level", () => {
  assert.deepEqual([0.0005, 0.005, 0.03, 0.2].map(S.stars), ["***", "**", "*", ""]);
  assert.deepEqual([0.0005, 0.005, 0.03, 0.2].map(S.gloss), ["very unlikely to be chance", "unlikely to be chance", "probably not chance", "could be chance"]);
});
