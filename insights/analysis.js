// Insights analysis: "Break down by" crosstabs on every chart, a "What's related" scan of all pairs of
// questions, models (what predicts an outcome), and AI themes for written answers. Everything uses the
// respondents matching the current filters. Statistics come from stats.js (window.SVStats).
(function () {
  "use strict";
  var S = window.SVStats;
  var X = null;            // context from insights.js
  var vars = [], byId = {};
  var breakdown = "";      // variable id, or ""
  var view = "charts";
  var relTimer = null, lastModel = null, editing = null;

  // ---------- variables ----------
  // Every question that can be compared: choices (category, ordered when the answers have a natural
  // order) and scores or numbers. Plus the interview language and enumerator.
  function buildVars() {
    vars = []; byId = {};
    var def = X.D.definition;
    def.questions.forEach(function (q) {
      if (q.type === "one" || q.type === "scale") {
        var order = X.answerOrder(q), labels = X.answerLabels(q);
        add({ id: q.id, q: q, label: X.tr(q.text), kind: "category", ordinal: q.type === "scale" || q.role === "age", order: order, labels: labels, get: function (r) { var a = r.a[q.id]; return a == null || a === "" ? null : a; } });
      } else if (q.type === "score" || q.type === "number") {
        // A rating whose range changed between versions (all versions shown) isn't one scale: leave it out
        // of breakdowns, "What's related" and models until a single version is picked.
        if (q.type === "score" && X.D.allVersions && X.D.ratingRanges && X.D.ratingRanges[q.id]) return;
        add({ id: q.id, q: q, label: X.tr(q.text), kind: "number", get: function (r) { var a = r.a[q.id]; return typeof a === "number" && isFinite(a) ? a : null; } });
      }
    });
    if (def.languages.length > 1) add({ id: "_lang", label: "Interview language", kind: "category", order: def.languages, labels: def.languageNames || {}, get: function (r) { return r.lang || null; } });
    if (X.D.form.mode === "interviewer") {
      var names = {}; X.D.responses.forEach(function (r) { if (r.e) names[r.e] = r.e; });
      add({ id: "_enum", label: "Enumerator", kind: "category", order: Object.keys(names).sort(), labels: names, get: function (r) { return r.e || null; } });
    }
    function add(v) { vars.push(v); byId[v.id] = v; }
  }
  function labelOf(v, k) { return (v.labels && v.labels[k] != null) ? v.labels[k] : String(k); }
  function rows() { return X.ndx.allFiltered().map(function (d) { return d.r; }); }
  function short(s, n) { s = String(s || ""); n = n || 60; return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function fmtP(p) { return p < 0.001 ? "p < 0.001" : "p = " + p.toFixed(3); }
  function evidence(p) { return p < S.alpha() ? "significant" : "not significant"; }
  var stars = S.stars;

  // ---------- standard terms, each with a short definition ----------
  var GLOSSARY = {
    "Positive correlation": "As one answer increases, the other tends to increase as well.",
    "Negative correlation": "As one answer increases, the other tends to decrease.",
    "Association": "The answers to one question are distributed differently across the groups of the other. An association has no direction.",
    "Difference between groups": "A number or rating differs between the groups of a question (tested on ranks, not only the mean).",
    "Effect size": function () { return "How large an association is, separate from how many people answered. Labelled negligible, weak, moderate or strong using " + (custom("v") || custom("rho") || custom("eps") ? "the cut-offs set for this form" : "Cohen's cut-offs") + " for each measure."; },
    "Spearman's ρ": function () { var c = S.settings().rho; return "Spearman's rank correlation (rho), from −1 to +1. 0 means no monotonic relationship. From ±" + num(c[0]) + " is weak, ±" + num(c[1]) + " moderate, ±" + num(c[2]) + " strong."; },
    "Cramér's V": function () { var c = S.settings().v; return "Strength of association between two categorical questions, from 0 (none) to 1 (complete). From " + num(c[0]) + " is weak, " + num(c[1]) + " moderate and " + num(c[2]) + " strong when one question has two groups; for bigger tables these are divided by √(smaller side − 1)."; },
    "ε²": function () { var c = S.settings().eps; return "Epsilon-squared: the share of variation in ranks explained by the groups, from 0 to 1. From " + num(c[0]) + " is weak, " + num(c[1]) + " moderate, " + num(c[2]) + " strong."; },
    "Spearman correlation": "A test of whether two ordered questions or numbers rise or fall together, using ranks.",
    "Chi-square test": "χ² test of independence: tests whether the answers to two categorical questions are unrelated.",
    "Kruskal–Wallis test": "A rank-based (non-parametric) test of whether a number or rating differs between groups.",
    "p": function () { return "p-value: the probability of a result at least this large if there were truly no association. Below " + num(S.alpha()) + " is called significant."; },
    "q": function () { return "q-value: the p-value adjusted for testing many pairs at once (Benjamini–Hochberg false discovery rate). Below " + num(S.alpha()) + " is called significant."; },
    "Benjamini–Hochberg correction": function () { return "Adjusts p-values when many tests are run, so that among results called significant only about " + num(S.alpha() * 100) + "% are expected to be false positives."; },
    "Significance": function () { var s = S.settings().stars; return "*** below " + num(s[2]) + ", very unlikely to be chance. ** below " + num(s[1]) + ", unlikely to be chance. * below " + num(s[0]) + ", probably not chance. No stars: could be chance."; },
    "Minimum respondents": function () { return "A pair of questions is tested only when at least " + S.settings().minN + " respondents answered both."; },
    "n": "Number of respondents who answered both questions.",
    "Standardized residual": "The cell where the observed count is furthest above what independence would predict: the combination that stands out most.",
    "Association matrix": "Every pair of questions in a grid. Colour shows the kind of association and its depth the effect size; blank cells are not significant.",
    "Correlation does not imply causation": "An association can come from a third factor or from how people were sampled; it does not show that one answer causes the other.",
    "Crosstab": "A table of one question's answers split by the groups of another.",
    "95% confidence interval": "The range that would contain the true value in 95% of repeated samples. If it crosses 0 (or 1 for an odds ratio), the effect is unclear.",
    "Odds ratio": "How many times the odds of the outcome are multiplied for this answer, compared with the reference answer. 1 means no difference.",
    "Coefficient": "How much higher or lower the outcome is on average for this answer (or for each 1 higher), holding the other questions equal.",
  };
  var TEST_TERM = { "chi-square": "Chi-square test", Spearman: "Spearman correlation", "Kruskal-Wallis": "Kruskal–Wallis test" };
  var EFFECT_TERM = { "Cramér's V": "Cramér's V", "Spearman's rho": "Spearman's ρ", "epsilon-squared": "ε²" };
  function num(x) { return String(+(+x).toFixed(4)); }
  // Values a team can change, by term: which setting, and what each box is called.
  var EDIT = {
    "Cramér's V": { key: "v", title: "Cramér's V cut-offs (two groups)", boxes: ["Weak", "Moderate", "Strong"] },
    "Spearman's ρ": { key: "rho", title: "Spearman's ρ cut-offs", boxes: ["Weak", "Moderate", "Strong"] },
    "ε²": { key: "eps", title: "Epsilon-squared cut-offs", boxes: ["Weak", "Moderate", "Strong"] },
    "Significance": { key: "stars", title: "Significance levels", boxes: ["*", "**", "***"] },
    "q": { key: "stars", title: "Significance levels", boxes: ["*", "**", "***"] },
    "p": { key: "stars", title: "Significance levels", boxes: ["*", "**", "***"] },
    "Minimum respondents": { key: "minN", title: "Minimum respondents per test", boxes: ["Respondents"] },
  };
  function custom(key) { return JSON.stringify(S.settings()[key]) !== JSON.stringify(S.defaults()[key]); }
  function defOf(key) { var d = GLOSSARY[key]; return typeof d === "function" ? d() : (d || ""); }
  // A term with its definition: shown on hover, keyboard focus or tap, in one shared bubble kept inside the screen.
  // Terms with values (cut-offs, significance levels) open the same bubble with the values to change on tap.
  function term(label, key) {
    key = key || label;
    var ed = EDIT[key], b = X.el("button", { type: "button", class: "term" + (ed ? " editable" + (custom(ed.key) ? " custom" : "") : ""), text: label, "aria-label": label + ". " + defOf(key) + (ed ? " Activate to change the values." : "") });
    if (ed) b.setAttribute("aria-haspopup", "dialog");
    b.dataset.k = key;
    return b;
  }
  function place(el, b, width) {
    var r = b.getBoundingClientRect(), W = document.documentElement.clientWidth, w = Math.min(width, W - 24);
    el.style.width = w + "px";
    el.style.left = Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2)) + "px";
    var h = el.offsetHeight, top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    el.style.top = Math.max(8, Math.min(innerHeight - h - 8, top)) + "px";
  }
  var tipEl = null, tipFor = null;
  function showTip(b) {
    if (editEl && !editEl.hidden) return; // the value editor is open: don't cover it
    if (!tipEl) { tipEl = X.el("div", { class: "termtip", role: "tooltip", hidden: "" }); document.body.append(tipEl); }
    tipFor = b; tipEl.textContent = defOf(b.dataset.k) + (EDIT[b.dataset.k] ? " Tap to change." : ""); tipEl.hidden = false;
    place(tipEl, b, 280);
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; tipFor = null; }

  // ---------- changing the values, in the same bubble ----------
  var editEl = null, editFor = null;
  function openEditor(b) {
    hideTip();
    var key = b.dataset.k, ed = EDIT[key], cur = S.settings()[ed.key], def = S.defaults()[ed.key];
    var vals = Array.isArray(cur) ? cur : [cur], defs = Array.isArray(def) ? def : [def];
    if (!editEl) { editEl = X.el("div", { class: "termedit", role: "dialog", hidden: "" }); document.body.append(editEl); }
    editEl.textContent = "";
    editEl.setAttribute("aria-label", ed.title);
    var inputs = vals.map(function (v, i) {
      return X.el("input", { type: "number", inputmode: "decimal", step: ed.key === "minN" ? "1" : "any", min: "0", value: num(v), id: "tv-" + ed.key + "-" + i, "aria-label": ed.title + ": " + ed.boxes[i] });
    });
    var err = X.el("p", { class: "error", hidden: "" });
    var save = X.el("button", { type: "button", class: "button small", text: "Save" });
    var reset = X.el("button", { type: "button", class: "link", text: "Reset to default" });
    var cancel = X.el("button", { type: "button", class: "link", text: "Cancel" });
    editEl.append(
      X.el("p", { class: "tetitle", text: ed.title }),
      X.el("p", { class: "tedef", text: defOf(key) }),
      X.el("div", { class: "tefields" }, inputs.map(function (inp, i) { return X.el("label", { for: inp.id }, [X.el("span", { text: ed.boxes[i] }), inp]); })),
      X.el("p", { class: "tenote", text: (custom(ed.key) ? "Changed for this form. " : "") + "Default: " + defs.map(num).join(" · ") + (ed.key === "v" || ed.key === "rho" || ed.key === "eps" ? " (Cohen)" : "") + ". Applies to everyone on the team, for this form." }),
      err,
      X.el("div", { class: "teacts" }, [save, reset, cancel]));
    function send(value) {
      var next = S.settings();
      next[ed.key] = value;
      var same = JSON.stringify(next) === JSON.stringify(S.defaults());
      save.disabled = reset.disabled = true; err.hidden = true;
      X.api("/api/insights/analysis", { form: X.D.form.id, analysis: same ? null : next }).then(function (r) {
        X.D.analysis = r.analysis; S.configure(r.analysis); closeEditor(); update();
      }).catch(function (e) { err.textContent = e.message; err.hidden = false; save.disabled = reset.disabled = false; });
    }
    save.addEventListener("click", function () {
      if (inputs.some(function (inp) { return inp.value.trim() === "" || !isFinite(Number(inp.value)); })) { err.textContent = "Fill in every box with a number."; err.hidden = false; return; }
      var v = inputs.map(function (inp) { return Number(inp.value); });
      send(ed.key === "minN" ? v[0] : v);
    });
    reset.addEventListener("click", function () { send(def); });
    cancel.addEventListener("click", function () { closeEditor(); });
    editEl.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT") save.click(); });
    editFor = b; editEl.hidden = false; place(editEl, b, 320);
    inputs[0].focus({ preventScroll: true }); inputs[0].select();
  }
  function closeEditor() {
    if (!editEl || editEl.hidden) return;
    editEl.hidden = true;
    var b = editFor; editFor = null;
    if (b && document.body.contains(b)) b.focus({ preventScroll: true });
  }
  document.addEventListener("mouseover", function (e) { var b = e.target.closest && e.target.closest(".term"); if (b) showTip(b); else if (tipFor && !tipFor.matches(":focus")) hideTip(); });
  document.addEventListener("focusin", function (e) { if (e.target.classList && e.target.classList.contains("term")) showTip(e.target); });
  document.addEventListener("focusout", function (e) { if (e.target === tipFor) hideTip(); });
  document.addEventListener("click", function (e) {
    if (editEl && !editEl.hidden && editEl.contains(e.target)) return;
    var b = e.target.closest && e.target.closest(".term");
    if (b && EDIT[b.dataset.k]) { if (editFor === b && !editEl.hidden) closeEditor(); else openEditor(b); return; }
    closeEditor();
    if (b) showTip(b); else hideTip();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (editEl && !editEl.hidden) closeEditor(); else hideTip(); } });
  // Follow the term while scrolling; close the definition once its term leaves the screen.
  window.addEventListener("scroll", function () {
    if (editFor && editEl && !editEl.hidden) place(editEl, editFor, 320);
    if (!tipFor) return;
    var r = tipFor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) hideTip(); else showTip(tipFor);
  }, { passive: true });
  function frag(parts) { var f = document.createDocumentFragment(); parts.forEach(function (x) { f.append(typeof x === "string" ? document.createTextNode(x) : x); }); return f; }
  // Labels come from SVStats so every form, tab and table size uses the same rules.
  var cutsFor = S.effectCuts, strength = S.effectLabel, gloss = S.gloss;
  function times(r) {
    var h = Math.round(r * 2) / 2;
    return h === 1.5 ? "one and a half times" : h === 2 ? "twice" : (h % 1 ? h.toFixed(1) : String(h)) + " times";
  }
  // The finding in one sentence, built only from the test's own numbers and the questions' labels.
  // Every answer is named with its question so the sentence stands on its own.
  function finding(t) {
    var d = t.detail || {}, pc = function (x) { return Math.round(x * 100) + "%"; }, Q = function (v) { return "“" + short(v.label, 48) + "”"; };
    if (t.test === "chi-square" && d.cell) {
      var c = d.cell, ratio = c.overall > 0 ? c.inGroup / c.overall : 0;
      var how = ratio >= 1.25 ? "about " + times(ratio) + " as likely as average" : "more likely than average";
      return "Respondents who answered “" + short(c.group, 40) + "” to " + Q(t.a) + " were " + how + " to answer “" + short(c.answer, 40) + "” to " + Q(t.b) + " (" + pc(c.inGroup) + " vs " + pc(c.overall) + " overall).";
    }
    if (t.test === "Kruskal-Wallis" && d.high) {
      var hi = "“" + short(labelOf(d.cat, d.high.k), 40) + "”", lo = "“" + short(labelOf(d.cat, d.low.k), 40) + "”";
      return d.groups === 2
        ? "Respondents who answered " + hi + " to " + Q(d.cat) + " had a higher mean for " + Q(d.num) + " than those who answered " + lo + ": " + d.high.m.toFixed(1) + " against " + d.low.m.toFixed(1) + "."
        : "Respondents who answered " + hi + " to " + Q(d.cat) + " had the highest mean for " + Q(d.num) + " (" + d.high.m.toFixed(1) + "), and those who answered " + lo + " the lowest (" + d.low.m.toFixed(1) + ").";
    }
    if (t.test === "Spearman") return "Respondents who gave higher answers to " + Q(t.a) + " tended to give " + (t.rho > 0 ? "higher" : "lower") + " answers to " + Q(t.b) + ".";
    return "The answers to " + Q(t.a) + " and " + Q(t.b) + " are associated.";
  }


  function levelsIn(v, recs) {
    var seen = {};
    recs.forEach(function (r) { var k = v.get(r); if (k != null) seen[k] = (seen[k] || 0) + 1; });
    var ks = (v.order || []).filter(function (k) { return seen[k]; });
    Object.keys(seen).forEach(function (k) { if (ks.indexOf(k) < 0) ks.push(k); });
    return { keys: ks, counts: seen };
  }

  // ---------- one test between two variables ----------
  function pairTest(a, b, recs) {
    var pairs = recs.map(function (r) { return [a.get(r), b.get(r)]; }).filter(function (p) { return p[0] != null && p[1] != null; });
    if (pairs.length < S.settings().minN) return null;
    var t, detail = {};
    if (a.kind === "category" && b.kind === "category") {
      if (a.ordinal && b.ordinal) {
        t = S.spearman(pairs.map(function (p) { return a.order.indexOf(p[0]); }), pairs.map(function (p) { return b.order.indexOf(p[1]); }));
      } else {
        var la = uniq(pairs.map(function (p) { return p[0]; })), lb = uniq(pairs.map(function (p) { return p[1]; }));
        var table = la.map(function () { return lb.map(function () { return 0; }); });
        pairs.forEach(function (p) { table[la.indexOf(p[0])][lb.indexOf(p[1])]++; });
        t = S.chiSquare(table);
        if (t) detail = biggestCell(a, b, la, lb, table);
      }
    } else if (a.kind === "number" && b.kind === "number") {
      t = S.spearman(pairs.map(function (p) { return p[0]; }), pairs.map(function (p) { return p[1]; }));
    } else {
      var cat = a.kind === "category" ? a : b, num = cat === a ? b : a, ci = cat === a ? 0 : 1;
      if (cat.ordinal) t = S.spearman(pairs.map(function (p) { return cat.order.indexOf(p[ci]); }), pairs.map(function (p) { return p[1 - ci]; }));
      else {
        var groups = {};
        pairs.forEach(function (p) { (groups[p[ci]] = groups[p[ci]] || []).push(p[1 - ci]); });
        var keys = Object.keys(groups).filter(function (k) { return groups[k].length >= 3; });
        t = S.kruskal(keys.map(function (k) { return groups[k]; }));
        if (t) {
          var means = keys.map(function (k) { return { k: k, m: avg(groups[k]), n: groups[k].length }; }).sort(function (x, y) { return y.m - x.m; });
          detail = { high: means[0], low: means[means.length - 1], groups: means.length, cat: cat, num: num };
        }
      }
    }
    if (!t || isNaN(t.p)) return null;
    t.a = a; t.b = b; t.detail = detail;
    return t;
  }
  function uniq(xs) { var s = []; xs.forEach(function (x) { if (s.indexOf(x) < 0) s.push(x); }); return s; }
  function avg(xs) { return xs.reduce(function (s, x) { return s + x; }, 0) / xs.length; }
  // The cell furthest above what independence predicts, to describe a chi-square result in words.
  function biggestCell(a, b, la, lb, table) {
    var rs = table.map(function (r) { return r.reduce(function (s, v) { return s + v; }, 0); });
    var cs = lb.map(function (_, j) { return table.reduce(function (s, r) { return s + r[j]; }, 0); });
    var n = rs.reduce(function (s, v) { return s + v; }, 0), best = null;
    table.forEach(function (r, i) {
      if (rs[i] < 10) return;
      r.forEach(function (v, j) {
        var e = rs[i] * cs[j] / n, res = (v - e) / Math.sqrt(e);
        if (!best || res > best.res) best = { res: res, group: labelOf(a, la[i]), answer: labelOf(b, lb[j]), inGroup: v / rs[i], overall: cs[j] / n };
      });
    });
    return best ? { cell: best } : {};
  }
  // The finding as the title, then the question pair and, for chi-square, the cell it comes from.
  function describe(t) {
    var wrap = X.el("div", { class: "relhead" }, [X.el("p", { class: "relfind", text: finding(t) }),
      X.el("p", { class: "relpair", text: "“" + short(t.a.label, 70) + "” × “" + short(t.b.label, 70) + "”" })]);
    var d = t.detail || {};
    if (t.test === "chi-square" && d.cell) wrap.append(X.el("p", { class: "relpair" }, [frag(["Largest ", term("standardized residual", "Standardized residual"), ": " + d.cell.group + " × " + d.cell.answer + "."])]));
    return wrap;
  }



  // ---------- tabs ----------
  function tabs() {
    var wrap = X.el("div", { class: "segtabs", role: "tablist", "aria-label": "Views" });
    [["charts", "Charts"], ["related", "What's related"], ["models", "Models"]].forEach(function (t) {
      var b = X.el("button", { type: "button", role: "tab", id: "tab-" + t[0], "aria-selected": String(view === t[0]), "aria-controls": t[0] === "charts" ? "cards" : "view-" + t[0], text: t[1] });
      b.addEventListener("click", function () { setView(t[0]); });
      wrap.append(b);
    });
    return wrap;
  }
  function setView(v) {
    view = v;
    ["charts", "related", "models"].forEach(function (k) {
      document.getElementById("tab-" + k).setAttribute("aria-selected", String(k === v));
      (k === "charts" ? X.grid : document.getElementById("view-" + k)).hidden = k !== v;
    });
    if (v === "related") drawRelated();
    if (v === "models") drawModels();
    if (v === "charts") window.dispatchEvent(new Event("resize"));
  }

  // ---------- break down by ----------
  function breakdownControl() {
    var sel = X.el("select", { id: "breakdown", "aria-label": "Break down every chart by" });
    sel.append(X.el("option", { value: "", text: "No breakdown" }));
    vars.filter(function (v) { return v.kind === "category" && (v.order || []).length >= 2 && (v.order || []).length <= 12; }).forEach(function (v) {
      sel.append(X.el("option", { value: v.id, text: short(v.label, 50) }));
    });
    sel.addEventListener("change", function () { breakdown = sel.value; update(); });
    var ic = X.el("span", { class: "bdicon", "aria-hidden": "true" });
    ic.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>';
    return X.el("label", { class: "bd", title: "Break down every chart by another question" }, [ic, X.el("span", { class: "bdtext", text: "Break down by" }), sel]);
  }

  function crossFor(entry, recs) {
    var host = entry.cross;
    if (!host) { host = entry.cross = X.el("div", { class: "cross" }); (entry.side || entry.card).prepend(host); }
    host.textContent = "";
    var bv = byId[breakdown], q = entry.q;
    if (!bv || !q || bv.q === q) { host.hidden = true; return; }
    if (q.type === "score" && !byId[q.id]) { host.hidden = true; return; } // range changed between versions: see the card's note
    host.hidden = false;
    var lv = levelsIn(bv, recs), groups = lv.keys.slice(0, 8);
    var inGroup = function (r, g) { return bv.get(r) === g; };
    var head = X.el("tr", {}, [X.el("th", { text: "" })].concat(groups.map(function (g) {
      return X.el("th", {}, [X.el("span", { text: short(labelOf(bv, g), 18) }), X.el("small", { text: "n=" + recs.filter(function (r) { return inGroup(r, g) && answered(q, r); }).length })]);
    })));
    var tb = X.el("tbody"), verdict = null;
    if (q.type === "score" || q.type === "number") {
      ["Average", "Median"].forEach(function (what) {
        tb.append(X.el("tr", {}, [X.el("th", { text: what })].concat(groups.map(function (g) {
          var xs = recs.filter(function (r) { return inGroup(r, g) && typeof r.a[q.id] === "number"; }).map(function (r) { return r.a[q.id]; }).sort(function (a, b) { return a - b; });
          // Median of an even count is the average of the two middle answers.
          var mid = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
          var v = !xs.length ? "–" : what === "Average" ? avg(xs).toFixed(1) : (Number.isInteger(mid) ? String(mid) : mid.toFixed(1));
          return X.el("td", { text: v });
        }))));
      });
      verdict = pairTest(bv, byId[q.id], recs);
    } else {
      var multi = q.type === "many", order = X.answerOrder(q), labels = X.answerLabels(q);
      order.forEach(function (k) {
        var cells = groups.map(function (g) {
          var base = recs.filter(function (r) { return inGroup(r, g) && answered(q, r); });
          var hit = base.filter(function (r) { var a = r.a[q.id]; return multi ? Array.isArray(a) && a.indexOf(k) >= 0 : a === k; }).length;
          var pc = base.length ? Math.round(hit / base.length * 100) : 0;
          var td = X.el("td", { text: base.length ? pc + "%" : "–" });
          td.style.setProperty("--w", pc + "%");
          return td;
        });
        tb.append(X.el("tr", {}, [X.el("th", { text: short(labels[k] || k, 40) })].concat(cells)));
      });
      if (!multi && byId[q.id]) verdict = pairTest(bv, byId[q.id], recs);
    }
    var table = X.el("table", { class: "crosstab" }, [X.el("thead", {}, [head]), tb]);
    host.append(X.el("h3", { text: "By " + short(bv.label, 50) }));
    // Say which respondents this is, so a filtered table isn't read as everyone.
    var total = X.ndx.size(), ownFilter = entry.chart && entry.chart.filters().length;
    if (recs.length < total || ownFilter) {
      host.append(X.el("p", { class: "hint crossbase", text: (recs.length < total ? recs.length + " of " + total + " respondents match your filters" : "All " + total + " respondents") + (ownFilter ? ". This question's own filter isn't applied here, so every answer still shows" : "") + "." }));
    }
    if (lv.keys.length < 2) {
      // Filtering to one group of the breakdown leaves nothing to compare; a test would be meaningless.
      host.append(X.el("p", { class: "verdict", text: lv.keys.length ? "Only one group of “" + short(bv.label, 40) + "” (" + short(labelOf(bv, lv.keys[0]), 30) + ") matches your filters, so there is nothing to compare. Clear that filter to compare groups." : "No respondents match your filters." }));
      return;
    }
    host.append(X.el("div", { class: "scroll" }, [table]));
    if (lv.keys.length > groups.length) host.append(X.el("p", { class: "hint", text: "Showing the 8 largest groups." }));
    host.append(verdictLine(verdict, q.type === "many"));
  }
  function answered(q, r) { var a = r.a[q.id]; return q.type === "many" ? Array.isArray(a) && a.length > 0 : a != null && a !== ""; }
  function verdictLine(t, multi) {
    if (multi) return X.el("p", { class: "verdict" , text: "Several answers were allowed, so no single test applies. Compare the percentages." });
    if (!t) return X.el("p", { class: "verdict", text: "Too few respondents in these groups to test the difference." });
    var sig = t.p < S.alpha();
    var p = X.el("p", { class: "verdict" + (sig ? " sig" : "") });
    p.append(X.el("strong", { text: (sig ? "Significant " + stars(t.p) + ", " : "Not significant, ") + gloss(t.p) + ". " }),
      frag([(sig ? finding(t) + " " : ""), term("Effect size"), ": " + strength(t) + " (", term(EFFECT_TERM[t.effectName] || t.effectName), " " + (t.test === "Spearman" ? t.rho : t.effect).toFixed(2) + "). ",
        X.el("span", { class: "vdetail" }, [frag([term(TEST_TERM[t.test] || t.test), ", ", term("p"), " " + fmtP(t.p).replace(/^p /, "") + "."])])]));
    if (t.lowExpected) p.append(document.createTextNode(" Some groups are small, so treat this with care."));
    return p;
  }

  // ---------- what's related ----------
  function drawRelated() {
    var box = document.getElementById("view-related");
    box.textContent = "";
    var recs = rows();
    var cands = vars.filter(function (v) { return v.kind === "number" || (v.order || []).length <= 15; });
    var tests = [];
    for (var i = 0; i < cands.length; i++) for (var j = i + 1; j < cands.length; j++) {
      if (cands[i].id.charAt(0) === "_" && cands[j].id.charAt(0) === "_") continue;
      var t = pairTest(cands[i], cands[j], recs);
      if (t) tests.push(t);
    }
    var qs = S.bh(tests.map(function (t) { return t.p; }));
    tests.forEach(function (t, k) { t.q = qs[k]; });
    var found = tests.filter(function (t) { return t.q < S.alpha() && strength(t) !== "negligible"; }).sort(function (a, b) { return a.q - b.q || b.effect - a.effect; });
    box.append(
      X.el("h2", { text: "What's related" }),
      X.el("p", { class: "lead" }, [frag(["Every pair of questions was tested on the " + recs.length + " respondents matching your filters (" + tests.length + " tests). P-values are adjusted for multiple comparisons with the ", term("Benjamini–Hochberg correction"), " and shown as ", term("q"), "-values; only significant associations (q < " + num(S.alpha()) + ") with at least a weak ", term("effect size", "Effect size"), " are listed. Pairs need at least " + S.settings().minN + " ", term("respondents", "Minimum respondents"), " answering both. ", term("Correlation does not imply causation"), "."])])
    );
    if (!found.length) { box.append(X.el("p", { class: "note", text: "No clear relationships at this sample size." })); return; }
    var map = relMatrix(cands, tests); if (map) box.append(map);
    var ul = X.el("ul", { class: "related" });
    found.slice(0, 40).forEach(function (t) {
      var li = X.el("li", { class: "relcard", id: "rel-" + t.a.id + "-" + t.b.id });
      var kind = t.test === "Spearman" ? (t.rho > 0 ? "Positive correlation" : "Negative correlation") : t.test === "chi-square" ? "Association" : "Difference between groups";
      li.append.apply(li, [X.el("div", { class: "relkind " + (t.test === "Spearman" ? (t.rho > 0 ? "pos" : "neg") : "grp") }, [term(kind)]), describe(t), relGauge(t),
        X.el("p", { class: "relmeta" }, [frag([term(TEST_TERM[t.test] || t.test), " · ", term(EFFECT_TERM[t.effectName] || t.effectName), " = " + (t.test === "Spearman" ? t.rho : t.effect).toFixed(2) + " · ", term("q"), " " + fmtP(t.q).replace(/^p /, "") + " · " + t.n + " respondents"])])]);
      var cat = [t.a, t.b].find(function (v) { return v.kind === "category" && (v.order || []).length <= 12; });
      var other = cat === t.a ? t.b : t.a;
      if (cat && other.q) {
        var b = X.el("button", { type: "button", class: "link", text: "See the crosstab" });
        b.addEventListener("click", function () { var sel = document.getElementById("breakdown"); sel.value = cat.id; breakdown = cat.id; setView("charts"); update(); setTimeout(function () { var c = document.querySelector('[data-q="' + other.q.id + '"]'); if (c) c.scrollIntoView({ block: "start", behavior: "smooth" }); }, 250); });
        li.append(b);
      }
      ul.append(li);
    });
    box.append(ul);
    if (found.length > 40) box.append(X.el("p", { class: "hint", text: "Showing the 40 strongest of " + found.length + "." }));
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ---------- visuals on each "What's related" card ----------
  // How strong a link is, on one scale for every test: each test's own weak / moderate / strong cut-offs
  // (see strength()) sit at the same places, so cards can be compared. 0 = no link, 1 = at or past "max".
  function position(t) {
    var c = cutsFor(t), e = Math.abs(t.test === "Spearman" ? t.rho : t.effect), stops = [0].concat(c);
    for (var i = 1; i < stops.length; i++) if (e < stops[i]) return (i - 1 + (e - stops[i - 1]) / (stops[i] - stops[i - 1])) / 4;
    return 1;
  }
  // The link itself: a marker on a none-to-strong scale. Links with a direction (higher goes with higher,
  // or with lower) get a two-sided scale around "no link", so which way and how far are both visible.
  function relGauge(t) {
    var pos = position(t), signed = t.test === "Spearman", st = strength(t);
    var words = signed ? (t.rho > 0 ? "positive correlation" : "negative correlation") : t.test === "chi-square" ? "association" : "difference between groups";
    var g = X.el("div", { class: "gauge" + (signed ? " signed " + (t.rho > 0 ? "pos" : "neg") : ""), role: "img", "aria-label": "Effect size " + st + ", " + words + " (" + t.effectName + " " + (signed ? t.rho : t.effect).toFixed(2) + ")" });
    var track = X.el("div", { class: "gtrack2" });
    var zones = ["none", "weak", "moderate", "strong"];
    (signed ? zones.slice().reverse().concat(zones) : zones).forEach(function (z) { track.append(X.el("span", { class: "zone z-" + z })); });
    var at = signed ? 50 + (t.rho > 0 ? 1 : -1) * pos * 50 : pos * 100;
    var from = signed ? Math.min(50, at) : 0, width = signed ? Math.abs(at - 50) : at;
    track.append(X.el("span", { class: "gfill", style: "left:" + from + "%;width:" + width + "%" }), X.el("span", { class: "gmark", style: "left:" + at + "%" }));
    g.append(track);
    var labels = X.el("div", { class: "glabels" }, signed
      ? [X.el("span", { text: "Strong negative" }), X.el("span", { text: "0" }), X.el("span", { text: "Strong positive" })]
      : [X.el("span", { text: "None" }), X.el("span", { text: "Weak" }), X.el("span", { text: "Moderate" }), X.el("span", { text: "Strong" })]);
    var sig = X.el("div", { class: "ghead" }, [X.el("strong", {}, [term("Significance"), X.el("span", { class: "stars", "aria-label": "q " + fmtP(t.q).replace(/^p /, ""), text: stars(t.q) })]), X.el("span", { class: "gev", text: cap(gloss(t.q)) })]);
    var head = X.el("div", { class: "ghead" }, [X.el("strong", {}, [frag([term("Effect size"), ": " + st])])]);
    return X.el("div", { class: "relgauge" }, [sig, head, g, labels]);
  }

  function shortQ(v) { if (!v.q) return v.label; var i = X.D.definition.questions.indexOf(v.q); return "Q" + (i + 1); }
  // Association matrix: one cell per pair of questions, darker for a larger effect size; green when higher
  // goes with higher, red when higher goes with lower, grey-green for "differs by group". Pairs with no
  // clear link (after the correction) stay blank. Tapping a cell goes to its card.
  function relMatrix(cands, tests) {
    var qsv = cands.filter(function (v) { return tests.some(function (t) { return t.a === v || t.b === v; }); });
    if (qsv.length < 3) return null;
    var find = function (a, b) { return tests.find(function (t) { return (t.a === a && t.b === b) || (t.a === b && t.b === a); }); };
    var tbl = X.el("table", { class: "relmatrix" });
    var head = X.el("tr", {}, [X.el("th", { text: "" })].concat(qsv.slice(0, -1).map(function (v) { return X.el("th", { scope: "col", title: v.label, text: shortQ(v) }); })));
    tbl.append(X.el("thead", {}, [head]));
    var tb = X.el("tbody");
    qsv.forEach(function (row, i) {
      if (i === 0) return;
      var tr = X.el("tr", {}, [X.el("th", { scope: "row", title: row.label, text: shortQ(row) })]);
      qsv.slice(0, -1).forEach(function (col, j) {
        if (j >= i) { tr.append(X.el("td", { class: "off" })); return; }
        var t = find(row, col), td = X.el("td");
        if (t && t.q < S.alpha() && strength(t) !== "negligible") {
          var pos = position(t), kind = t.test === "Spearman" ? (t.rho > 0 ? "pos" : "neg") : "grp";
          var b = X.el("button", { type: "button", class: "cell " + kind, style: "--s:" + Math.max(0.18, pos).toFixed(2), title: shortQ(row) + " × " + shortQ(col) + ": " + (kind === "pos" ? "positive correlation" : kind === "neg" ? "negative correlation" : "association") + ", effect size " + strength(t) + ", q " + fmtP(t.q).replace(/^p /, "") });
          b.setAttribute("aria-label", b.title);
          b.addEventListener("click", function () { var c = document.getElementById("rel-" + t.a.id + "-" + t.b.id); if (c) { c.scrollIntoView({ block: "center", behavior: "smooth" }); c.classList.add("flash"); setTimeout(function () { c.classList.remove("flash"); }, 1200); } });
          td.append(b);
        } else td.append(X.el("span", { class: "cell none", title: shortQ(row) + " × " + shortQ(col) + ": " + (t ? "not significant" : "not tested") }));
        tr.append(td);
      });
      tb.append(tr);
    });
    tbl.append(tb);
    var key = X.el("div", { class: "relkey" }, [
      X.el("span", {}, [X.el("i", { class: "cell pos", style: "--s:1" }), term("Positive correlation")]),
      X.el("span", {}, [X.el("i", { class: "cell neg", style: "--s:1" }), term("Negative correlation")]),
      X.el("span", {}, [X.el("i", { class: "cell grp", style: "--s:1" }), term("Association"), document.createTextNode(" / group difference")]),
      X.el("span", {}, [X.el("i", { class: "cell grp", style: "--s:.25" }), document.createTextNode("Paler = smaller "), term("effect size", "Effect size")]),
      X.el("span", {}, [X.el("i", { class: "cell none" }), document.createTextNode("Blank = not significant")]),
    ]);
    var names = X.el("details", { class: "relnames" }, [X.el("summary", { text: "Question numbers" }), X.el("ol", {}, qsv.filter(function (v) { return v.q; }).map(function (v) { return X.el("li", { value: X.D.definition.questions.indexOf(v.q) + 1, text: short(v.label, 90) }); }))]);
    return X.el("section", { class: "relmap" }, [X.el("h3", {}, [term("Association matrix")]), X.el("div", { class: "scroll" }, [tbl]), key, names]);
  }



  // ---------- models ----------
  // A saved model can name a question this view can't use: not in this version, or a rating whose range
  // changed between versions (all versions shown). Says which, or returns null.
  function unusable(m) {
    var gone = [m.outcome.id].concat(m.predictors.map(function (p) { return p.id; })).filter(function (id) { return id && !byId[id]; });
    if (!gone.length) return null;
    var names = gone.map(function (id) { var q = X.D.definition.questions.find(function (x) { return x.id === id; }); return q ? X.tr(q.text) : id; });
    return "“" + short(names.join("”, “"), 120) + "” can't be used here" + (X.D.allVersions && gone.some(function (id) { return X.D.ratingRanges && X.D.ratingRanges[id]; }) ? ": its rating range changed between versions. Pick one version above to run this model." : ": it isn't in this version of the form.");
  }
  function drawModels() {
    var box = document.getElementById("view-models");
    box.textContent = "";
    box.append(X.el("h2", { text: "Models: what goes with an outcome?" }),
      X.el("p", { class: "lead", text: "Pick an outcome, such as listening weekly, and the questions to look at together. The model shows how each one is linked with the outcome when the others are taken into account. Models use the respondents matching your filters." }));
    var saved = X.el("div", { class: "saved" });
    (X.D.models || []).forEach(function (m, i) {
      var c = X.el("div", { class: "savedmodel" }, [X.el("strong", { text: m.name }), X.el("span", { class: "hint", text: short(labelFor(m.outcome.id), 60) + " · " + m.predictors.length + " question" + (m.predictors.length === 1 ? "" : "s") })]);
      var run = X.el("button", { type: "button", class: "button small", text: "Run" });
      run.addEventListener("click", function () {
        var why = unusable(m);
        if (why) { var e = c.querySelector(".error") || c.appendChild(X.el("p", { class: "error", role: "alert" })); e.textContent = why; return; }
        editing = { index: i, model: JSON.parse(JSON.stringify(m)) }; drawModels(); runModel();
      });
      var edit = X.el("button", { type: "button", class: "link", text: "Edit" });
      edit.addEventListener("click", function () { editing = { index: i, model: JSON.parse(JSON.stringify(m)) }; drawModels(); });
      var del = X.el("button", { type: "button", class: "link danger", text: "Delete" });
      del.addEventListener("click", function () { window.SVDialog.confirm({ title: "Delete the saved model?", body: "“" + m.name + "” is removed for everyone on the team.", ok: "Delete model", danger: true }).then(function (yes) { if (!yes) return; var list = X.D.models.slice(); list.splice(i, 1); saveModels(list); }); });
      c.append(X.el("div", { class: "row" }, [run, edit, del]));
      saved.append(c);
    });
    if ((X.D.models || []).length) box.append(X.el("h3", { text: "Saved for this form" }), saved);
    box.append(builder());
    box.append(X.el("div", { id: "model-result" }));
  }
  function labelFor(id) { return byId[id] ? byId[id].label : id; }

  function builder() {
    var m = editing ? editing.model : { name: "", outcome: { id: "", kind: "binary", yes: [] }, predictors: [] };
    if (!editing) editing = { index: -1, model: m };
    var panel = X.el("section", { class: "panel builder" }, [X.el("h3", { text: editing.index >= 0 ? "Edit “" + m.name + "”" : "New model" })]);
    var outSel = X.el("select", { id: "m-outcome" }, [X.el("option", { value: "", text: "Choose a question" })].concat(vars.filter(function (v) { return v.id.charAt(0) !== "_"; }).map(function (v) { return X.el("option", { value: v.id, text: short(v.label, 70) }); })));
    outSel.value = m.outcome.id || "";
    var yesBox = X.el("div", { class: "chips" });
    var predBox = X.el("div", { class: "predlist" });
    function fill() {
      var ov = byId[outSel.value];
      m.outcome.id = outSel.value;
      m.outcome.kind = ov && ov.kind === "number" ? "number" : "binary";
      yesBox.textContent = "";
      if (ov && ov.kind === "category") {
        yesBox.append(X.el("p", { class: "hint", text: "Which answers count as the outcome happening?" }));
        ov.order.forEach(function (k) {
          var on = m.outcome.yes.indexOf(k) >= 0;
          var b = X.el("button", { type: "button", class: "chip", role: "checkbox", "aria-checked": String(on), text: labelOf(ov, k) });
          b.addEventListener("click", function () { var i = m.outcome.yes.indexOf(k); if (i >= 0) m.outcome.yes.splice(i, 1); else m.outcome.yes.push(k); b.setAttribute("aria-checked", String(i < 0)); });
          yesBox.append(b);
        });
      } else if (ov) yesBox.append(X.el("p", { class: "hint", text: "A number or score: the model shows how much higher or lower it is on average (linear regression)." }));
      m.predictors = m.predictors.filter(function (p) { return p.id !== m.outcome.id; });
      predBox.textContent = "";
      vars.forEach(function (v) {
        if (v.id === m.outcome.id) return;
        var on = m.predictors.some(function (p) { return p.id === v.id; });
        var cb = X.el("input", { type: "checkbox", checked: on });
        cb.addEventListener("change", function () {
          if (cb.checked) m.predictors.push({ id: v.id, kind: v.kind });
          else m.predictors = m.predictors.filter(function (p) { return p.id !== v.id; });
        });
        predBox.append(X.el("label", { class: "check" }, [cb, X.el("span", { text: short(v.label, 80) + (v.kind === "number" ? " (number)" : "") })]));
      });
    }
    outSel.addEventListener("change", function () { m.outcome.yes = []; fill(); });
    fill();
    var name = X.el("input", { type: "text", id: "m-name", value: m.name, placeholder: "e.g. Who listens weekly" });
    name.addEventListener("input", function () { m.name = name.value; });
    var err = X.el("p", { class: "error", role: "alert", hidden: "" });
    var run = X.el("button", { type: "button", class: "button", text: "Run the model" });
    run.addEventListener("click", function () { err.hidden = true; runModel(err); });
    var save = X.el("button", { type: "button", class: "button outline", text: editing.index >= 0 ? "Save changes" : "Save to this form" });
    save.addEventListener("click", function () {
      err.hidden = true;
      if (!m.name.trim()) { err.textContent = "Give the model a name first."; err.hidden = false; name.focus(); return; }
      var list = (X.D.models || []).slice();
      if (editing.index >= 0) list[editing.index] = m; else list.push(m);
      window.SVBusy.run(save, "Saving…", saveModels(list, err));
    });
    var fresh = X.el("button", { type: "button", class: "link", text: "Start a new model" });
    fresh.addEventListener("click", function () { editing = null; lastModel = null; drawModels(); });
    panel.append(
      X.el("label", { class: "field" }, [X.el("span", { text: "What to predict (the outcome)" }), outSel]), yesBox,
      X.el("p", { class: "label", text: "Questions to look at together" }), predBox,
      X.el("label", { class: "field" }, [X.el("span", { text: "Name, to save it for this form" }), name]),
      err, X.el("div", { class: "row" }, [run, save, editing.index >= 0 ? fresh : null])
    );
    return panel;
  }

  function saveModels(list, err) {
    return X.api("/api/insights/models", { form: X.D.form.id, models: list }).then(function (r) {
      X.D.models = r.models; editing = null; drawModels();
    }).catch(function (e) { if (err) { err.textContent = e.message; err.hidden = false; } else window.SVDialog.alert({ body: e.message }); });
  }

  function runModel(err) {
    var m = editing.model, out = document.getElementById("model-result");
    var fail = function (msg) { if (err) { err.textContent = msg; err.hidden = false; } else { out.textContent = ""; out.append(X.el("p", { class: "error", text: msg })); } };
    if (!m.outcome.id) return fail("Choose what to predict.");
    if (m.outcome.kind === "binary" && !m.outcome.yes.length) return fail("Tick which answers count as the outcome happening.");
    if (!m.predictors.length) return fail("Tick at least one question to look at.");
    var gone = unusable(m); if (gone) return fail(gone);
    var recs = rows();
    var answers = recs.map(function (r) { var o = {}; vars.forEach(function (v) { o[v.id] = v.get(r); }); return o; });
    var d = S.design(answers, m.outcome, m.predictors), fit, warnings = [];
    if (d.n < 30) return fail("Only " + d.n + " respondents answered all of these questions. A model needs at least 30.");
    if (m.outcome.kind === "binary") {
      var yes = d.y.reduce(function (s, v) { return s + v; }, 0);
      if (!yes || yes === d.n) return fail("Everyone in these respondents gave the same outcome, so there is nothing to explain.");
      var epv = Math.min(yes, d.n - yes) / (d.cols.length - 1);
      if (epv < 10) warnings.push("Few respondents for this many predictors (" + Math.round(epv) + " per predictor; 10 or more is safer). Results may be unstable.");
    } else if (d.n < 10 * (d.cols.length - 1)) warnings.push("Few respondents for this many predictors. Results may be unstable.");
    d.cols.forEach(function (c) { if (c.count != null && c.count < 10) warnings.push("Only " + c.count + " respondents answered “" + labelOf(byId[c.pred], c.level) + "” to “" + short(labelFor(c.pred), 50) + "”, so its estimate is rough."); });
    try { fit = m.outcome.kind === "binary" ? S.logistic(d.X, d.y) : S.ols(d.X, d.y); }
    catch (e) { return fail(e.message); }
    if (fit.warnings.indexOf("separation") >= 0) warnings.push("One answer predicts the outcome almost perfectly, so some estimates are unreliable. Try removing that question or combining answers.");
    showResult(m, d, fit, warnings);
  }

  function showResult(m, d, fit, warnings) {
    var out = document.getElementById("model-result");
    out.textContent = "";
    var logit = fit.kind === "logistic";
    var ov = byId[m.outcome.id];
    var outcomeText = logit ? "“" + ov.label + "” is " + m.outcome.yes.map(function (k) { return labelOf(ov, k); }).join(" or ") : "“" + ov.label + "”";
    var resultRows = [];
    var t = X.el("table", { class: "plaintable modeltable" }, [X.el("thead", {}, [X.el("tr", {}, [X.el("th", { text: "Question" }), X.el("th", { text: "Answer" }), X.el("th", {}, [frag(logit ? [term("Odds ratio"), " (", term("95% CI", "95% confidence interval"), ")"] : [term("Coefficient"), " (", term("95% CI", "95% confidence interval"), ")"])]), X.el("th", {}, [term("p")])])])]);
    var tb = X.el("tbody");
    d.cols.forEach(function (c, i) {
      if (!c.pred) return;
      var v = byId[c.pred];
      var est = logit ? Math.exp(fit.coef[i]) : fit.coef[i], lo = logit ? Math.exp(fit.lo[i]) : fit.lo[i], hi = logit ? Math.exp(fit.hi[i]) : fit.hi[i];
      var ans = c.level != null ? labelOf(v, c.level) + " (vs " + labelOf(v, d.refs[c.pred]) + ")" : "each 1 higher";
      var fmt = function (x) { return logit ? x.toFixed(2) : (x >= 0 ? "+" : "") + x.toFixed(2); };
      var reading = logit ? (est >= 1 ? est.toFixed(1) + "× the odds" : "odds ×" + est.toFixed(2)) : (est >= 0 ? "+" : "") + est.toFixed(2);
      tb.append(X.el("tr", { class: fit.p[i] < S.alpha() ? "sig" : "" }, [
        X.el("td", { text: short(v.label, 60) }), X.el("td", { text: ans }),
        X.el("td", { text: fmt(est) + " (" + fmt(lo) + " to " + fmt(hi) + ")", title: logit ? "Odds ratio (95% confidence interval)" : "Coefficient (95% confidence interval)" }),
        X.el("td", { text: fmtP(fit.p[i]).replace(/^p /, "") + " " + stars(fit.p[i]) }),
      ]));
      resultRows.push({ question: v.label, answer: c.level != null ? labelOf(v, c.level) : null, reference: c.level != null ? labelOf(v, d.refs[c.pred]) : null, estimate: +est.toFixed(4), low: +lo.toFixed(4), high: +hi.toFixed(4), p: +fit.p[i].toPrecision(3), count: c.count == null ? null : c.count, reading: reading });
    });
    t.append(tb);
    var fitText = logit
      ? "McFadden pseudo R² " + fit.pseudoR2.toFixed(3) + " · likelihood-ratio test " + fmtP(fit.lrP)
      : "R² " + fit.r2.toFixed(3) + " (adjusted " + fit.adjR2.toFixed(3) + ") · whole model " + fmtP(fit.fP);
    var filters = (document.getElementById("chips") || {}).textContent || "";
    lastModel = { kind: fit.kind, outcome: outcomeText, respondents: d.n, leftOut: d.dropped, fit: fitText, filters: filters.replace(/ ✕/g, "; ").trim() || "none", warnings: warnings, rows: resultRows };
    out.append(
      X.el("h3", { text: (m.name ? m.name + ": " : "") + "results" }),
      X.el("p", { class: "lead", text: "Outcome: " + outcomeText + ". " + d.n + " respondents answered everything in the model" + (d.dropped ? "; " + d.dropped + " were left out because an answer was missing" : "") + ". " + fitText + "." }),
      X.el("p", { class: "hint", text: logit ? "An odds ratio above 1 means more likely, below 1 less likely, compared with the reference category in brackets, holding the other predictors constant. If the 95% confidence interval includes 1, the effect is not significant." : "Each coefficient is how much higher or lower the outcome is on average, compared with the reference category in brackets, holding the other predictors constant. If the 95% confidence interval includes 0, the effect is not significant." }),
      X.el("div", { class: "scroll" }, [t])
    );
    warnings.forEach(function (w) { out.append(X.el("p", { class: "note", text: w })); });
    var explainBox = X.el("div", { class: "explain" });
    var ex = X.el("button", { type: "button", class: "button outline", text: "Explain these results in plain words (AI)" });
    ex.addEventListener("click", function () {
      if (ex.classList.contains("is-busy")) return;
      window.SVBusy.button(ex, true, "Asking the AI… about 20 seconds");
      X.api("/api/ai/explain", { model: lastModel }).then(function (r) {
        explainBox.textContent = "";
        explainBox.append(X.el("h3", { text: "In plain words" }), X.el("p", { text: r.summary }));
        var ul = X.el("ul"); r.points.forEach(function (p) { ul.append(X.el("li", { text: p })); }); explainBox.append(ul);
        if (r.cautions.length) { var cu = X.el("ul", { class: "cautions" }); r.cautions.forEach(function (p) { cu.append(X.el("li", { text: p })); }); explainBox.append(X.el("p", { class: "label", text: "Cautions" }), cu); }
        explainBox.append(X.el("p", { class: "hint", text: "Written by AI from the table above. Check it against the numbers before sharing." }));
        window.SVBusy.button(ex, false);
      }).catch(function (e) { window.SVBusy.button(ex, false); explainBox.append(X.el("p", { class: "error", text: e.message })); });
    });
    out.append(X.el("div", { class: "row" }, [ex]), X.el("p", { class: "hint", text: "Only this results table is sent to the AI, never anyone's answers." }), explainBox);
  }

  // ---------- AI themes for written answers ----------
  // Saved on the server once made, and loaded with the page, so they stay until someone regenerates
  // them. The list is built once; filters only update its counts, so open "Examples" stay open.
  function themeKey(q, other) { return other ? q.id + "_other" : q.id; }
  function themesButton(entry, q, other) {
    var box = X.el("div", { class: "themes" });
    var make = X.el("button", { type: "button", class: "button outline small", text: "Group into themes (AI)" });
    var note = X.el("p", { class: "hint", text: "Sends these written answers (up to the latest 400) to the AI to group. No names are sent." });
    var list = X.el("div", { class: "themelist" });
    function run(fresh) {
      if (make.classList.contains("is-busy")) return;
      window.SVBusy.button(make, true, "Grouping… about 20 seconds");
      X.api("/api/ai/themes", { form: X.D.form.id, question: q.id, version: X.D.allVersions ? "all" : X.D.version, test: X.D.test, other: other, fresh: fresh }).then(function (r) {
        window.SVBusy.button(make, false);
        (X.D.themes = X.D.themes || {})[themeKey(q, other)] = r;
        if (X.getThemeFilter() && entry.themes && entry.themes.themes.some(function (t, i) { return X.getThemeFilter().id === themeId(entry, i); })) X.setThemeFilter(null);
        entry.themes = r; entry.themesBuilt = null; showMade(); drawThemes(entry);
      }).catch(function (e) { window.SVBusy.button(make, false); note.textContent = e.message; note.className = "error"; note.hidden = false; });
    }
    function showMade() { make.hidden = true; note.hidden = true; }
    make.addEventListener("click", function () { run(false); });
    entry.regenerate = function () {
      window.SVDialog.confirm({ title: "Regenerate the themes?", body: "The AI groups the answers again, including any that came in since. The current themes are replaced for everyone on the team.", ok: "Regenerate" })
        .then(function (yes) { if (yes) { make.hidden = false; run(true); } });
    };
    box.append(make, note, list);
    var saved = X.D.themes && X.D.themes[themeKey(q, other)];
    if (saved) { entry.themes = saved; showMade(); setTimeout(function () { drawThemes(entry); }); }
    return box;
  }
  function themeId(entry, i) { return (entry.q ? entry.q.id : "") + (entry.themesOther ? "_other" : "") + ":" + i; }
  function drawThemes(entry) {
    var r = entry.themes; if (!r) return;
    var list = entry.themesBox.querySelector(".themelist");
    if (entry.themesBuilt !== r) {
      // Build once per grouping.
      list.textContent = "";
      var ul = X.el("ul", { class: "themerows" });
      entry.themeRows = r.themes.map(function (t, i) {
        var id = themeId(entry, i);
        var bar = X.el("span", { class: "tbar" });
        var count = X.el("span", { class: "tcount" });
        var pick = X.el("button", { type: "button", class: "tpick", "aria-pressed": "false", title: "Show only the people in this theme", on: { click: function () { X.setThemeFilter({ id: id, name: t.name, uids: t.uids }); } } },
          [X.el("span", { class: "thead" }, [X.el("strong", { text: t.name }), count]), X.el("span", { class: "ttrack" }, [bar])]);
        var ex = X.el("details", {}, [X.el("summary", { text: "Examples" })]);
        var exl = X.el("ul", { class: "quotes small" }); t.examples.forEach(function (e) { exl.append(X.el("li", { text: e })); }); ex.append(exl);
        var li = X.el("li", {}, [pick, X.el("p", { class: "hint", text: t.description }), ex]);
        ul.append(li);
        return { t: t, id: id, li: li, bar: bar, count: count, pick: pick };
      });
      // Information under the list, then the one control in its own row.
      var info = X.el("p", { class: "hint themeinfo" });
      var again = X.el("button", { type: "button", class: "button outline small", text: "Regenerate themes", on: { click: function () { entry.regenerate(); } } });
      list.append(X.el("h3", { text: "Themes" }), ul, info, X.el("div", { class: "themetools" }, [again]));
      entry.themeList = ul; entry.themeInfo = info;
      entry.themesBuilt = r;
    }
    // Counts follow every filter except the theme filter itself.
    var shown = {}; X.rowsFor("theme").forEach(function (rec) { shown[rec.uid] = true; });
    var active = X.getThemeFilter();
    entry.themeRows.forEach(function (x) { x.n = x.t.uids.filter(function (u) { return shown[u]; }).length; });
    var max = Math.max.apply(null, entry.themeRows.map(function (x) { return x.n; }).concat([1]));
    entry.themeRows.slice().sort(function (a, b) { return b.n - a.n; }).forEach(function (x) {
      x.bar.style.width = Math.round((x.n / max) * 100) + "%";
      x.count.textContent = String(x.n);
      x.pick.setAttribute("aria-pressed", String(!!active && active.id === x.id));
      entry.themeList.append(x.li); // moving a node keeps its open "Examples"
    });
    var since = r.savedAt ? " on " + new Date(r.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
    entry.themeInfo.textContent = "Grouped by AI from " + r.grouped + " of " + r.total + " written answers" + since + ". Counts follow your filters; tap a theme to show only those people. Check the examples before quoting." + (r.note ? " AI note: " + r.note : "");
  }

  // ---------- public ----------
  window.SVAnalysis = {
    init: function (ctx) {
      X = ctx; breakdown = ""; view = "charts"; editing = null; lastModel = null;
      S.configure(X.D.analysis || null);
      buildVars();
      X.bar.insertBefore(breakdownControl(), X.bar.querySelector("#clear"));
      var t = tabs();
      X.grid.parentNode.insertBefore(t, X.grid);
      X.grid.setAttribute("role", "tabpanel");
      var rel = X.el("section", { id: "view-related", class: "analysis", role: "tabpanel", hidden: "" });
      var mod = X.el("section", { id: "view-models", class: "analysis", role: "tabpanel", hidden: "" });
      X.grid.after(rel, mod);
    },
    // Called by insights.js on every filter change.
    update: update,
    attachThemes: function (entry, q, other) { entry.themesOther = other; entry.themesBox = themesButton(entry, q, other); return entry.themesBox; },
  };
  function update() {
    if (!X) return;
    // A question's breakdown uses the same respondents as its chart: every filter except its own
    // (otherwise filtering a question to one answer showed that answer at 100% in every group).
    X.charts.forEach(function (c) {
      var entry = c.entry || c;
      if (entry.q && entry.card && entry.barChart) crossFor(entry, X.rowsFor(entry));
      if (entry.themes) drawThemes(entry);
    });
    if (view === "related") { clearTimeout(relTimer); relTimer = setTimeout(drawRelated, 200); }
  }
})();
