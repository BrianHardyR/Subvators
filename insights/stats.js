// Statistics for Insights: plain functions, no page code, so they run in the browser
// (window.SVStats) and in tests. Results are checked against scipy and statsmodels in
// tests/surveys-stats.test.mjs.
(function (root) {
  "use strict";

  // ---------- distributions ----------
  function lgamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, tmp = x + 5.5, ser = 1.000000000190015;
    tmp -= (x + 0.5) * Math.log(tmp);
    for (var j = 0; j < 6; j++) ser += c[j] / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  // Regularized upper incomplete gamma Q(a, x).
  function gammaQ(a, x) {
    if (x <= 0) return 1;
    var gln = lgamma(a), i, del, sum, ap;
    if (x < a + 1) {
      ap = a; sum = del = 1 / a;
      for (i = 0; i < 1000; i++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-15) break; }
      return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
    }
    var b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d, an;
    for (i = 1; i < 1000; i++) {
      an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return Math.exp(-x + a * Math.log(x) - gln) * h;
  }
  function chi2Sf(x, df) { return df > 0 ? Math.max(0, Math.min(1, gammaQ(df / 2, x / 2))) : NaN; }

  // Regularized incomplete beta I_x(a, b).
  function betacf(a, b, x) {
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap, m, m2, aa, del, h;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d; h = d;
    for (m = 1; m <= 1000; m++) {
      m2 = 2 * m;
      aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-15) break;
    }
    return h;
  }
  function ibeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  // Two-sided p-value for a t statistic.
  function tP(t, df) { return ibeta(df / (df + t * t), df / 2, 0.5); }
  // Standard normal: erfc with relative error below 1.2e-7.
  function normSf(z) {
    var x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.5 * x);
    var r = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    var upper = r / 2;
    return z >= 0 ? upper : 1 - upper;
  }
  function normP(z) { return Math.min(1, 2 * normSf(Math.abs(z))); }

  // ---------- tests ----------
  // Pearson chi-square test of independence (no continuity correction) with Cramér's V.
  function chiSquare(table) {
    var rows = table.filter(function (r) { return r.some(function (v) { return v > 0; }); });
    if (!rows.length) return null;
    var keepCols = rows[0].map(function (_, j) { return rows.some(function (r) { return r[j] > 0; }); });
    rows = rows.map(function (r) { return r.filter(function (_, j) { return keepCols[j]; }); });
    var R = rows.length, C = rows[0].length;
    if (R < 2 || C < 2) return null;
    var rs = rows.map(function (r) { return r.reduce(function (a, b) { return a + b; }, 0); });
    var cs = rows[0].map(function (_, j) { return rows.reduce(function (a, r) { return a + r[j]; }, 0); });
    var n = rs.reduce(function (a, b) { return a + b; }, 0), chi2 = 0, small = 0;
    for (var i = 0; i < R; i++) for (var j = 0; j < C; j++) {
      var e = rs[i] * cs[j] / n;
      if (e < 5) small++;
      chi2 += (rows[i][j] - e) * (rows[i][j] - e) / e;
    }
    var df = (R - 1) * (C - 1);
    return { test: "chi-square", stat: chi2, df: df, p: chi2Sf(chi2, df), n: n, effect: Math.sqrt(chi2 / (n * (Math.min(R, C) - 1))), effectName: "Cramér's V", k: Math.min(R, C) - 1, lowExpected: small / (R * C) > 0.2 };
  }

  function ranks(v) {
    var idx = v.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return a[0] - b[0]; });
    var r = new Array(v.length), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      var avg = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  }
  function pearson(x, y) {
    var n = x.length, mx = 0, my = 0, sxy = 0, sxx = 0, syy = 0, i;
    for (i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
    mx /= n; my /= n;
    for (i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
  }
  // Spearman rank correlation, p-value from the t approximation (as scipy does).
  function spearman(x, y) {
    var n = x.length;
    if (n < 4) return null;
    var rho = pearson(ranks(x), ranks(y));
    if (isNaN(rho)) return null;
    var p = Math.abs(rho) >= 1 ? 0 : tP(rho * Math.sqrt((n - 2) / (1 - rho * rho)), n - 2);
    return { test: "Spearman", stat: rho, df: n - 2, p: p, n: n, effect: Math.abs(rho), rho: rho, effectName: "Spearman's rho" };
  }
  // Kruskal-Wallis H test with tie correction; epsilon-squared as the effect size.
  function kruskal(groups) {
    groups = groups.filter(function (g) { return g.length > 0; });
    if (groups.length < 2) return null;
    var all = [], i;
    groups.forEach(function (g, gi) { g.forEach(function (v) { all.push([v, gi]); }); });
    var n = all.length;
    var r = ranks(all.map(function (a) { return a[0]; }));
    var sums = groups.map(function () { return 0; });
    for (i = 0; i < n; i++) sums[all[i][1]] += r[i];
    var h = 0;
    groups.forEach(function (g, gi) { h += sums[gi] * sums[gi] / g.length; });
    h = 12 / (n * (n + 1)) * h - 3 * (n + 1);
    var counts = {}, ties = 0;
    all.forEach(function (a) { counts[a[0]] = (counts[a[0]] || 0) + 1; });
    Object.keys(counts).forEach(function (k) { var t = counts[k]; ties += t * t * t - t; });
    var corr = 1 - ties / (n * n * n - n);
    if (corr <= 0) return null;
    h /= corr;
    var df = groups.length - 1;
    return { test: "Kruskal-Wallis", stat: h, df: df, p: chi2Sf(h, df), n: n, effect: h / (n - 1), effectName: "epsilon-squared" };
  }

  // Benjamini-Hochberg adjusted p-values (q-values), in the input order.
  function bh(ps) {
    var m = ps.length, order = ps.map(function (p, i) { return [p, i]; }).sort(function (a, b) { return a[0] - b[0]; });
    var q = new Array(m), prev = 1;
    for (var k = m - 1; k >= 0; k--) { prev = Math.min(prev, order[k][0] * m / (k + 1)); q[order[k][1]] = prev; }
    return q;
  }

  // ---------- regression ----------
  function invert(A) {
    var n = A.length, M = A.map(function (r, i) { return r.concat(A.map(function (_, j) { return i === j ? 1 : 0; })); });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-10) throw Object.assign(new Error("Some predictors carry the same information, so the model can't separate them. Remove one of them."), { code: "collinear" });
      var t = M[c]; M[c] = M[piv]; M[piv] = t;
      var d = M[c][c];
      for (var j = 0; j < 2 * n; j++) M[c][j] /= d;
      for (r = 0; r < n; r++) if (r !== c) { var f = M[r][c]; if (f) for (j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
    }
    return M.map(function (r) { return r.slice(n); });
  }
  function xtwx(X, w) {
    var k = X[0].length, A = [], i, j, r;
    for (i = 0; i < k; i++) { A.push(new Array(k).fill(0)); }
    for (r = 0; r < X.length; r++) { var x = X[r], wr = w ? w[r] : 1; for (i = 0; i < k; i++) { var v = x[i] * wr; if (v) for (j = i; j < k; j++) A[i][j] += v * x[j]; } }
    for (i = 0; i < k; i++) for (j = 0; j < i; j++) A[i][j] = A[j][i];
    return A;
  }
  function mulVec(A, v) { return A.map(function (r) { return r.reduce(function (s, a, i) { return s + a * v[i]; }, 0); }); }

  // Logistic regression by iteratively reweighted least squares. X includes the intercept column.
  function logistic(X, y) {
    var n = X.length, k = X[0].length, b = new Array(k).fill(0), cov, ll = 0, it, warnings = [];
    for (it = 0; it < 100; it++) {
      var w = new Array(n), z = new Array(n);
      for (var r = 0; r < n; r++) {
        var eta = X[r].reduce(function (s, x, i) { return s + x * b[i]; }, 0);
        var p = 1 / (1 + Math.exp(-eta)); p = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
        w[r] = p * (1 - p); z[r] = eta + (y[r] - p) / w[r];
      }
      cov = invert(xtwx(X, w));
      var rhs = new Array(k).fill(0);
      for (r = 0; r < n; r++) for (var i = 0; i < k; i++) rhs[i] += X[r][i] * w[r] * z[r];
      var nb = mulVec(cov, rhs), change = Math.max.apply(null, nb.map(function (v, i) { return Math.abs(v - b[i]); }));
      b = nb;
      if (change < 1e-10) break;
    }
    if (it >= 100 || b.some(function (v) { return Math.abs(v) > 15; })) warnings.push("separation");
    var w2 = [], ybar = y.reduce(function (a, v) { return a + v; }, 0) / n;
    ll = 0;
    for (var r2 = 0; r2 < n; r2++) {
      var e2 = X[r2].reduce(function (s, x, i) { return s + x * b[i]; }, 0), p2 = 1 / (1 + Math.exp(-e2));
      p2 = Math.min(Math.max(p2, 1e-15), 1 - 1e-15); w2.push(p2 * (1 - p2));
      ll += y[r2] ? Math.log(p2) : Math.log(1 - p2);
    }
    cov = invert(xtwx(X, w2));
    var ll0 = n * (ybar * Math.log(ybar) + (1 - ybar) * Math.log(1 - ybar));
    var se = cov.map(function (r, i) { return Math.sqrt(r[i]); });
    var lr = 2 * (ll - ll0);
    return {
      kind: "logistic", n: n, coef: b, se: se,
      z: b.map(function (v, i) { return v / se[i]; }),
      p: b.map(function (v, i) { return normP(v / se[i]); }),
      lo: b.map(function (v, i) { return v - 1.959964 * se[i]; }),
      hi: b.map(function (v, i) { return v + 1.959964 * se[i]; }),
      ll: ll, ll0: ll0, pseudoR2: 1 - ll / ll0, lrStat: lr, lrP: chi2Sf(lr, k - 1), warnings: warnings, iterations: it + 1,
    };
  }

  // Ordinary least squares. X includes the intercept column.
  function ols(X, y) {
    var n = X.length, k = X[0].length;
    if (n <= k) throw Object.assign(new Error("Not enough answers for this many predictors."), { code: "small" });
    var inv = invert(xtwx(X)), xty = new Array(k).fill(0), r, i;
    for (r = 0; r < n; r++) for (i = 0; i < k; i++) xty[i] += X[r][i] * y[r];
    var b = mulVec(inv, xty), ssr = 0, ybar = y.reduce(function (a, v) { return a + v; }, 0) / n, sst = 0;
    for (r = 0; r < n; r++) { var f = X[r].reduce(function (s, x, j) { return s + x * b[j]; }, 0); ssr += (y[r] - f) * (y[r] - f); sst += (y[r] - ybar) * (y[r] - ybar); }
    var df = n - k, s2 = ssr / df, se = inv.map(function (row, j) { return Math.sqrt(row[j] * s2); });
    var r2 = sst ? 1 - ssr / sst : 0, fStat = k > 1 ? ((sst - ssr) / (k - 1)) / s2 : NaN;
    return {
      kind: "linear", n: n, coef: b, se: se,
      t: b.map(function (v, j) { return v / se[j]; }),
      p: b.map(function (v, j) { return tP(v / se[j], df); }),
      lo: b.map(function (v, j) { return v - tCrit(df) * se[j]; }),
      hi: b.map(function (v, j) { return v + tCrit(df) * se[j]; }),
      r2: r2, adjR2: 1 - (1 - r2) * (n - 1) / df, fStat: fStat, fP: k > 1 ? ibeta(df / (df + (k - 1) * fStat), df / 2, (k - 1) / 2) : NaN, df: df, warnings: [],
    };
  }
  // Two-sided 95% critical value of t, by bisection on tP.
  function tCrit(df) {
    var lo = 0, hi = 50;
    for (var i = 0; i < 80; i++) { var mid = (lo + hi) / 2; if (tP(mid, df) > 0.05) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  // Build a model's design matrix from answer objects.
  //   outcome: { id, kind: "binary", yes: [answer ids] } or { id, kind: "number" }
  //   predictors: [{ id, kind: "category" | "number" }]
  // Categories use the most common answer as the reference. Rows missing any value are left out.
  function design(answers, outcome, predictors) {
    var ok = function (v, kind) { return kind === "number" ? typeof v === "number" && isFinite(v) : v != null && v !== "" && !Array.isArray(v); };
    var used = answers.filter(function (a) {
      if (!ok(a[outcome.id], outcome.kind === "number" ? "number" : "category")) return false;
      return predictors.every(function (p) { return ok(a[p.id], p.kind); });
    });
    var cols = [{ name: "(intercept)" }], refs = {};
    predictors.forEach(function (p) {
      if (p.kind === "number") { cols.push({ pred: p.id, name: p.id }); return; }
      var counts = {};
      used.forEach(function (a) { counts[a[p.id]] = (counts[a[p.id]] || 0) + 1; });
      var levels = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x] || (x < y ? -1 : 1); });
      refs[p.id] = levels[0];
      levels.slice(1).forEach(function (lv) { cols.push({ pred: p.id, level: lv, name: p.id + "=" + lv, count: counts[lv] }); });
    });
    var X = used.map(function (a) {
      return cols.map(function (c) { if (!c.pred) return 1; if (c.level == null) return a[c.pred]; return String(a[c.pred]) === c.level ? 1 : 0; });
    });
    var y = used.map(function (a) { return outcome.kind === "number" ? a[outcome.id] : (outcome.yes.indexOf(a[outcome.id]) >= 0 ? 1 : 0); });
    return { X: X, y: y, cols: cols, refs: refs, n: used.length, dropped: answers.length - used.length };
  }

  // Analysis values. Defaults are Cohen's effect-size conventions and the usual significance levels;
  // a form's team can change them (saved per form, applied with configure()). Every label reads these.
  var DEFAULTS = { stars: [0.05, 0.01, 0.001], v: [0.1, 0.3, 0.5], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 20 };
  var cfg = JSON.parse(JSON.stringify(DEFAULTS));
  function configure(o) {
    cfg = JSON.parse(JSON.stringify(DEFAULTS));
    if (o) Object.keys(DEFAULTS).forEach(function (k) { if (o[k] != null) cfg[k] = JSON.parse(JSON.stringify(o[k])); });
    return settings();
  }
  function settings() { return JSON.parse(JSON.stringify(cfg)); }
  function defaults() { return JSON.parse(JSON.stringify(DEFAULTS)); }
  function alpha() { return cfg.stars[0]; }
  // Effect-size cut-offs (weak, moderate, strong) plus the end of the display scale, per test.
  // Cramér's V cut-offs shrink with the table's smaller side, k = smaller side − 1: the two-group values over √k.
  function effectCuts(t) {
    if (t.test === "chi-square") { var r = Math.sqrt(Math.max(1, t.k || 1)); return cfg.v.map(function (x) { return x / r; }).concat(Math.min(1, cfg.v[2] / r * 5 / 3)); }
    if (t.test === "Spearman") return cfg.rho.concat(Math.min(1, cfg.rho[2] * 1.6));
    return cfg.eps.concat(Math.min(1, cfg.eps[2] * 15 / 7));
  }
  function effectLabel(t) {
    var e = Math.abs(t.effect), c = effectCuts(t);
    return e < c[0] ? "negligible" : e < c[1] ? "weak" : e < c[2] ? "moderate" : "strong";
  }
  function stars(p) { var s = cfg.stars; return p < s[2] ? "***" : p < s[1] ? "**" : p < s[0] ? "*" : ""; }
  // Plain reading of a p- or q-value, fixed per significance level.
  function gloss(p) { var s = cfg.stars; return p < s[2] ? "very unlikely to be chance" : p < s[1] ? "unlikely to be chance" : p < s[0] ? "probably not chance" : "could be chance"; }

  root.SVStats = { configure: configure, settings: settings, defaults: defaults, alpha: alpha, effectCuts: effectCuts, effectLabel: effectLabel, stars: stars, gloss: gloss, chiSquare: chiSquare, spearman: spearman, kruskal: kruskal, bh: bh, logistic: logistic, ols: ols, design: design, chi2Sf: chi2Sf, tP: tP, normP: normP, ranks: ranks };
})(typeof window !== "undefined" ? window : globalThis);
