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
  function evidence(p) { return p < 0.001 ? "very strong evidence" : p < 0.01 ? "strong evidence" : p < 0.05 ? "some evidence" : "no clear evidence"; }
  function strength(t) {
    var e = t.effect;
    if (t.test === "chi-square") return e < 0.1 ? "very weak" : e < 0.2 ? "weak" : e < 0.3 ? "moderate" : "strong";
    if (t.test === "Spearman") return e < 0.1 ? "very weak" : e < 0.3 ? "weak" : e < 0.5 ? "moderate" : "strong";
    return e < 0.01 ? "very weak" : e < 0.06 ? "weak" : e < 0.14 ? "moderate" : "strong";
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
    if (pairs.length < 20) return null;
    var t, detail = {};
    if (a.kind === "category" && b.kind === "category") {
      if (a.ordinal && b.ordinal) {
        t = S.spearman(pairs.map(function (p) { return a.order.indexOf(p[0]); }), pairs.map(function (p) { return b.order.indexOf(p[1]); }));
        if (t) detail = { trend: trendOf(a, b, pairs.map(function (p) { return [p[0], b.order.indexOf(p[1])]; })) };
      } else {
        var la = uniq(pairs.map(function (p) { return p[0]; })), lb = uniq(pairs.map(function (p) { return p[1]; }));
        var table = la.map(function () { return lb.map(function () { return 0; }); });
        pairs.forEach(function (p) { table[la.indexOf(p[0])][lb.indexOf(p[1])]++; });
        t = S.chiSquare(table);
        if (t) detail = biggestCell(a, b, la, lb, table);
      }
    } else if (a.kind === "number" && b.kind === "number") {
      t = S.spearman(pairs.map(function (p) { return p[0]; }), pairs.map(function (p) { return p[1]; }));
      if (t) detail = { trend: trendOf(a, b, pairs) };
    } else {
      var cat = a.kind === "category" ? a : b, num = cat === a ? b : a, ci = cat === a ? 0 : 1;
      if (cat.ordinal) {
        t = S.spearman(pairs.map(function (p) { return cat.order.indexOf(p[ci]); }), pairs.map(function (p) { return p[1 - ci]; }));
        // Draw the trend along the ordered question (x), averaging the other one (y). describe() uses a then b.
        if (t) detail = { trend: trendOf(cat, num, pairs.map(function (p) { return [p[ci], p[1 - ci]]; })), flip: cat !== a };
      }
      else {
        var groups = {};
        pairs.forEach(function (p) { (groups[p[ci]] = groups[p[ci]] || []).push(p[1 - ci]); });
        var keys = Object.keys(groups).filter(function (k) { return groups[k].length >= 3; });
        t = S.kruskal(keys.map(function (k) { return groups[k]; }));
        if (t) {
          var means = keys.map(function (k) { return { k: k, m: avg(groups[k]), n: groups[k].length }; }).sort(function (x, y) { return y.m - x.m; });
          var allNums = pairs.map(function (p) { return p[1 - ci]; });
          detail = { high: means[0], low: means[means.length - 1], cat: cat, num: num, means: means, min: Math.min.apply(null, allNums), max: Math.max.apply(null, allNums) };
        }
      }
    }
    if (!t || isNaN(t.p)) return null;
    t.a = a; t.b = b; t.detail = detail;
    return t;
  }
  // The average of y at each level of x (ordered answers), or in five equal-sized groups of x (numbers).
  // y is a number, or the position of an ordered answer (b.order), so a rising line means "higher goes with higher".
  function trendOf(xv, yv, xy) {
    var pts = [];
    if (xv.kind === "category") {
      xv.order.forEach(function (k) { var ys = xy.filter(function (p) { return p[0] === k; }).map(function (p) { return p[1]; }); if (ys.length >= 3) pts.push({ label: labelOf(xv, k), m: avg(ys), n: ys.length }); });
    } else {
      var sorted = xy.slice().sort(function (p, q) { return p[0] - q[0]; }), bins = Math.min(5, new Set(sorted.map(function (p) { return p[0]; })).size);
      for (var i = 0; i < bins; i++) {
        var part = sorted.slice(Math.floor(i * sorted.length / bins), Math.floor((i + 1) * sorted.length / bins));
        if (!part.length) continue;
        var lo = part[0][0], hi = part[part.length - 1][0];
        pts.push({ label: lo === hi ? String(lo) : lo + "–" + hi, m: avg(part.map(function (p) { return p[1]; })), n: part.length });
      }
    }
    var ys = xy.map(function (p) { return p[1]; });
    return { x: xv, y: yv, points: pts, min: yv.kind === "category" ? 0 : Math.min.apply(null, ys), max: yv.kind === "category" ? yv.order.length - 1 : Math.max.apply(null, ys) };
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
  function describe(t) {
    var A = short(t.a.label, 70), B = short(t.b.label, 70);
    if (t.test === "Spearman") return (t.rho > 0 ? "Higher answers to “" + A + "” go with higher answers to “" + B + "”." : "Higher answers to “" + A + "” go with lower answers to “" + B + "”.");
    if (t.test === "chi-square" && t.detail.cell) {
      var c = t.detail.cell;
      return "Answers to “" + B + "” differ by “" + A + "”. For example, " + Math.round(c.inGroup * 100) + "% of " + c.group + " said " + c.answer + ", against " + Math.round(c.overall * 100) + "% overall.";
    }
    if (t.test === "Kruskal-Wallis" && t.detail.high) {
      var d = t.detail;
      return "“" + short(d.num.label, 70) + "” differs by “" + short(d.cat.label, 70) + "”: highest for " + labelOf(d.cat, d.high.k) + " (average " + d.high.m.toFixed(1) + "), lowest for " + labelOf(d.cat, d.low.k) + " (" + d.low.m.toFixed(1) + ").";
    }
    return "“" + A + "” and “" + B + "” are related.";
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
    var p = X.el("p", { class: "verdict" + (t.p < 0.05 ? " sig" : "") });
    p.append(X.el("strong", { text: t.p < 0.05 ? "The groups differ: " : "No clear difference: " }),
      document.createTextNode(evidence(t.p) + ", " + strength(t) + " (" + t.test + ", " + fmtP(t.p) + ", " + t.effectName + " " + t.effect.toFixed(2) + ")."));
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
    var found = tests.filter(function (t) { return t.q < 0.05 && strength(t) !== "very weak"; }).sort(function (a, b) { return a.q - b.q || b.effect - a.effect; });
    box.append(
      X.el("h2", { text: "What's related" }),
      X.el("p", { class: "lead", text: "Every pair of questions was tested on the " + recs.length + " respondents matching your filters: " + tests.length + " tests. With this many tests some look related by chance, so each result is corrected for that (Benjamini–Hochberg). Related doesn't mean one causes the other." })
    );
    if (!found.length) { box.append(X.el("p", { class: "note", text: "No clear relationships at this sample size." })); return; }
    var ul = X.el("ul", { class: "related" });
    found.slice(0, 40).forEach(function (t) {
      var li = X.el("li", { class: "relcard" });
      li.append.apply(li, [relBadges(t), X.el("p", { class: "reltext", text: describe(t) }), relChart(t),
        X.el("p", { class: "relmeta", text: t.test + " · " + t.effectName + " " + t.effect.toFixed(2) + " · corrected " + fmtP(t.q).replace("p", "q") + " · " + t.n + " respondents" })].filter(Boolean));
      var cat = [t.a, t.b].find(function (v) { return v.kind === "category" && (v.order || []).length <= 12; });
      var other = cat === t.a ? t.b : t.a;
      if (cat && other.q) {
        var b = X.el("button", { type: "button", class: "link", text: "See the breakdown" });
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
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) { var n = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); (kids || []).forEach(function (c) { n.append(c); }); return n; }
  function icon(paths) { var i = svg("svg", { viewBox: "0 0 24 24", class: "i", "aria-hidden": "true" }); i.innerHTML = paths; return i; }
  var ICONS = {
    up: '<path d="M4 18 10 12l4 3 6-8"/><path d="M15 7h5v5"/>',
    down: '<path d="M4 6l6 6 4-3 6 8"/><path d="M15 17h5v-5"/>',
    groups: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  };
  // Direction (or kind of difference), how strong the link is, and how sure we are: icons and meters,
  // each with its words, so nothing depends on colour or on reading the sentence.
  function relBadges(t) {
    var dir = t.test === "Spearman" ? (t.rho > 0 ? ["up", "Rise together"] : ["down", "One up, other down"]) : ["groups", "Differs by group"];
    var st = strength(t), lvl = { weak: 1, moderate: 2, strong: 3 }[st] || 0;
    var ev = t.q < 0.001 ? 3 : t.q < 0.01 ? 2 : 1;
    function meter(n, of, label, cls) {
      var m = X.el("span", { class: "meter " + cls, role: "img", "aria-label": label });
      for (var i = 1; i <= of; i++) m.append(X.el("span", { class: "seg" + (i <= n ? " on" : "") }));
      return m;
    }
    return X.el("div", { class: "relbadges" }, [
      X.el("span", { class: "reldir " + dir[0] }, [icon(ICONS[dir[0]]), X.el("span", { text: dir[1] })]),
      X.el("span", { class: "relmeter", title: cap(st) + " link (" + t.effectName + " " + t.effect.toFixed(2) + ")" }, [meter(lvl, 3, cap(st) + " link", "str"), X.el("span", { text: cap(st) })]),
      X.el("span", { class: "relmeter", title: cap(evidence(t.q)) + " (corrected " + fmtP(t.q).replace("p", "q") + ")" }, [meter(ev, 3, cap(evidence(t.q)), "ev"), X.el("span", { text: ["", "Some", "Strong", "Very strong"][ev] + " evidence" })]),
    ]);
  }
  function relChart(t) {
    var d = t.detail || {}, f = function (v) { return v.toFixed(1); };
    // Trend: the average of one question at each level of the other.
    if (d.trend && d.trend.points.length >= 2) {
      var tr = d.trend, pts = tr.points, W = 300, H = 80, L = 6, Rr = 6, T = 18, B = 20, span = (tr.max - tr.min) || 1;
      var x = function (i) { return L + i * (W - L - Rr) / (pts.length - 1); }, y = function (v) { return T + (1 - (v - tr.min) / span) * (H - T - B); };
      var yName = tr.y.kind === "category" ? "answer" : "average";
      var g = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "reltrend", role: "img",
        "aria-label": "Average " + short(tr.y.label, 40) + " by " + short(tr.x.label, 40) + ": " + pts.map(function (p) { return p.label + " " + (tr.y.kind === "category" ? labelOf(tr.y, tr.y.order[Math.round(p.m)]) : f(p.m)); }).join(", ") });
      g.append(svg("line", { x1: L, x2: W - Rr, y1: H - B, y2: H - B, class: "base" }));
      g.append(svg("polyline", { points: pts.map(function (p, i) { return x(i) + "," + y(p.m); }).join(" "), class: "line" }));
      pts.forEach(function (p, i) { var c = svg("circle", { cx: x(i), cy: y(p.m), r: 4, class: "dot" }); c.append(svg("title", {}, [document.createTextNode(p.label + ": " + yName + " " + (tr.y.kind === "category" ? labelOf(tr.y, tr.y.order[Math.round(p.m)]) : f(p.m)) + " (" + p.n + " people)")])); g.append(c); });
      var first = svg("text", { x: L, y: H - 5, class: "lab" }); first.textContent = short(pts[0].label, 18);
      var last = svg("text", { x: W - Rr, y: H - 5, class: "lab end" }); last.textContent = short(pts[pts.length - 1].label, 18);
      g.append(first, last);
      // The values at both ends, so the slope reads as numbers (ordered answers: the nearest answer).
      if (tr.y.kind !== "category") [0, pts.length - 1].forEach(function (i) { var v = svg("text", { x: x(i), y: Math.max(10, y(pts[i].m) - 8), class: "val" + (i ? " end" : "") }); v.textContent = f(pts[i].m); g.append(v); });
      var cap0 = tr.y.kind === "category" ? "Typical answer to “" + short(tr.y.label, 40) + "”, from " + labelOf(tr.y, tr.y.order[0]) + " to " + labelOf(tr.y, tr.y.order[tr.y.order.length - 1]) : "Average “" + short(tr.y.label, 40) + "”";
      return X.el("figure", { class: "relchart" }, [g, X.el("figcaption", { text: cap0 + ", by “" + short(tr.x.label, 40) + "”" })]);
    }
    // Group averages: one bar per group, on the number's own range; highest and lowest marked.
    if (d.means && d.means.length >= 2) {
      var ms = d.means.length > 6 ? d.means.slice(0, 3).concat(d.means.slice(-3)) : d.means, lo = Math.min(0, d.min), hi = d.max, sp = (hi - lo) || 1;
      var list = X.el("ul", { class: "relbars", role: "img", "aria-label": "Average " + short(d.num.label, 40) + ": " + ms.map(function (m) { return labelOf(d.cat, m.k) + " " + f(m.m); }).join(", ") });
      ms.forEach(function (m, i) {
        var tag = m === d.means[0] ? " high" : m === d.means[d.means.length - 1] ? " low" : "";
        list.append(X.el("li", { class: "relbar" + tag }, [X.el("span", { class: "rl", text: short(labelOf(d.cat, m.k), 22) }), X.el("span", { class: "rt" }, [X.el("span", { class: "rf", style: "width:" + Math.max(2, 100 * (m.m - lo) / sp) + "%" })]), X.el("span", { class: "rv", text: f(m.m) })]));
      });
      return X.el("figure", { class: "relchart" }, [list, X.el("figcaption", { text: "Average “" + short(d.num.label, 40) + "” (" + (Number.isInteger(lo) ? lo : f(lo)) + " to " + (Number.isInteger(hi) ? hi : f(hi)) + ")" + (d.means.length > 6 ? ", highest and lowest 3 groups" : "") })]);
    }
    // One answer: this group against everyone.
    if (d.cell) {
      var c = d.cell;
      var rows = X.el("ul", { class: "relbars", role: "img", "aria-label": Math.round(c.inGroup * 100) + "% of " + c.group + " against " + Math.round(c.overall * 100) + "% of everyone" }, [
        X.el("li", { class: "relbar high" }, [X.el("span", { class: "rl", text: short(c.group, 22) }), X.el("span", { class: "rt" }, [X.el("span", { class: "rf", style: "width:" + Math.max(2, 100 * c.inGroup) + "%" })]), X.el("span", { class: "rv", text: Math.round(c.inGroup * 100) + "%" })]),
        X.el("li", { class: "relbar" }, [X.el("span", { class: "rl", text: "Everyone" }), X.el("span", { class: "rt" }, [X.el("span", { class: "rf", style: "width:" + Math.max(2, 100 * c.overall) + "%" })]), X.el("span", { class: "rv", text: Math.round(c.overall * 100) + "%" })]),
      ]);
      return X.el("figure", { class: "relchart" }, [rows, X.el("figcaption", { text: "Share who said “" + short(c.answer, 40) + "”" })]);
    }
    return null;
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
    var t = X.el("table", { class: "plaintable modeltable" }, [X.el("thead", {}, [X.el("tr", {}, [X.el("th", { text: "Question" }), X.el("th", { text: "Answer" }), X.el("th", { text: logit ? "Odds ratio (95% range)" : "Difference (95% range)" }), X.el("th", { text: "Evidence" })])])]);
    var tb = X.el("tbody");
    d.cols.forEach(function (c, i) {
      if (!c.pred) return;
      var v = byId[c.pred];
      var est = logit ? Math.exp(fit.coef[i]) : fit.coef[i], lo = logit ? Math.exp(fit.lo[i]) : fit.lo[i], hi = logit ? Math.exp(fit.hi[i]) : fit.hi[i];
      var ans = c.level != null ? labelOf(v, c.level) + " (vs " + labelOf(v, d.refs[c.pred]) + ")" : "each 1 higher";
      var fmt = function (x) { return logit ? x.toFixed(2) : (x >= 0 ? "+" : "") + x.toFixed(2); };
      var reading = logit ? (est >= 1 ? est.toFixed(1) + "× the odds" : "odds ×" + est.toFixed(2)) : (est >= 0 ? "+" : "") + est.toFixed(2);
      tb.append(X.el("tr", { class: fit.p[i] < 0.05 ? "sig" : "" }, [
        X.el("td", { text: short(v.label, 60) }), X.el("td", { text: ans }),
        X.el("td", { text: fmt(est) + " (" + fmt(lo) + " to " + fmt(hi) + ")", title: logit ? "Odds ratio (95% range)" : "Difference (95% range)" }),
        X.el("td", { text: cap(evidence(fit.p[i])) + " · " + fmtP(fit.p[i]) }),
      ]));
      resultRows.push({ question: v.label, answer: c.level != null ? labelOf(v, c.level) : null, reference: c.level != null ? labelOf(v, d.refs[c.pred]) : null, estimate: +est.toFixed(4), low: +lo.toFixed(4), high: +hi.toFixed(4), p: +fit.p[i].toPrecision(3), count: c.count == null ? null : c.count, reading: reading });
    });
    t.append(tb);
    var fitText = logit
      ? "McFadden pseudo R² " + fit.pseudoR2.toFixed(3) + " · whole model " + fmtP(fit.lrP)
      : "R² " + fit.r2.toFixed(3) + " (adjusted " + fit.adjR2.toFixed(3) + ") · whole model " + fmtP(fit.fP);
    var filters = (document.getElementById("chips") || {}).textContent || "";
    lastModel = { kind: fit.kind, outcome: outcomeText, respondents: d.n, leftOut: d.dropped, fit: fitText, filters: filters.replace(/ ✕/g, "; ").trim() || "none", warnings: warnings, rows: resultRows };
    out.append(
      X.el("h3", { text: (m.name ? m.name + ": " : "") + "results" }),
      X.el("p", { class: "lead", text: "Outcome: " + outcomeText + ". " + d.n + " respondents answered everything in the model" + (d.dropped ? "; " + d.dropped + " were left out because an answer was missing" : "") + ". " + fitText + "." }),
      X.el("p", { class: "hint", text: logit ? "An odds ratio above 1 means more likely, below 1 less likely, compared with the answer in brackets, with the other questions held equal. If the range crosses 1, the link is unclear." : "Each difference is how much higher or lower the outcome is on average, compared with the answer in brackets, with the other questions held equal. If the range crosses 0, the link is unclear." }),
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
