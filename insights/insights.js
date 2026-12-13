// Insights: live fieldwork progress and a click-to-filter dashboard for one form.
// crossfilter holds the answers in the browser; dc.js draws charts that filter each other.
(function () {
  "use strict";

  var app = document.getElementById("app");
  var formId = decodeURIComponent((location.pathname.split("/")[2] || "").trim());
  var params = new URLSearchParams(location.search);
  var D = null;          // data from /api/insights/data
  var allRows = [], themeDim = null, themeFilter = null, checks = { runs: 0, failures: [] };
  var ndx, all, charts = [], map = null, mapLayer = null, mapDim = null, mapFitted = false;
  var Z = { 90: 1.645, 95: 1.96, 99: 2.576 };

  // ---------- helpers ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === "text") n.textContent = v;
      else if (k === "on") Object.keys(v).forEach(function (ev) { n.addEventListener(ev, v[ev]); });
      else if (k === "value") n.value = v == null ? "" : v;
      else if (k === "checked" || k === "disabled" || k === "selected") n[k] = Boolean(v);
      else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c) n.append(c); });
    return n;
  }
  function main() { return D.definition.languages[0]; }
  function tr(t) { return t ? t[main()] || "" : ""; }
  function pct(v, base) { return base ? Math.round((v / base) * 100) + "%" : "0%"; }
  function fmtDate(iso) { return iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never"; }
  // Through the shared data layer (insights/data.js). AI requests change nothing stored, so they leave the cache alone.
  function api(path, body) {
    if (!body) return window.SVData.get(path);
    return window.SVData.send(path, body, { invalidate: !/^\/api\/ai\//.test(path) });
  }
  var hasOptions = function (q) { return q.type === "one" || q.type === "many" || q.type === "scale"; };
  function answerLabels(q) {
    var m = {};
    if (q.type === "consent") { m.yes = "Yes"; m.no = "No"; }
    (q.options || []).forEach(function (o) { m[o.id] = tr(o.label) || o.id; });
    if (q.other) m.other = "Other";
    return m;
  }
  function answerOrder(q) {
    if (q.type === "consent") return ["yes", "no"];
    return (q.options || []).map(function (o) { return o.id; }).concat(q.other ? ["other"] : []);
  }
  // Ordered answers (scales, age groups, frequencies) keep their order; others sort by count.
  function keepsOrder(q) { return q.type === "scale" || q.type === "consent" || q.role === "age" || q.role === "place" || (q.options || []).length <= 4; }

  // A thin line under the app bar once the page has scrolled.
  // "/" opens search, as in Studio (search lives there).
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !/input|textarea|select/i.test(document.activeElement.tagName) && !document.querySelector("dialog[open]")) { e.preventDefault(); location.href = "/studio?search"; }
  });
  window.addEventListener("scroll", function () { document.body.classList.toggle("scrolled", window.scrollY > 4); }, { passive: true });
  // Initials in the app header, as in Studio.
  api("/api/auth/me").then(function (u) {
    var a = document.getElementById("avatar");
    if (a && u && u.name) a.textContent = u.name.split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase();
  }).catch(function () {});

  // ---------- load ----------
  function load() {
    var qs = "?form=" + encodeURIComponent(formId) + (params.get("version") ? "&version=" + encodeURIComponent(params.get("version")) : "") + (params.get("test") === "1" ? "&test=1" : "");
    // First visit: placeholder shapes. Switching version or test answers: the page dims until the new numbers arrive.
    if (!D) window.SVBusy.skeleton(app, "dashboard", 1, "Loading the dashboard…");
    else { app.classList.add("reloading"); app.setAttribute("aria-busy", "true"); }
    api("/api/insights/data" + qs).then(function (d) { D = d; app.classList.remove("reloading"); window.SVBusy.done(app); render(); }).catch(function (err) {
      app.classList.remove("reloading"); window.SVBusy.done(app);
      app.textContent = "";
      app.append(el("h1", { text: "Insights" }), el("p", { class: "error", text: err.message }));
      if (err.status === 401 || err.status === 403) app.append(el("p", {}, [el("a", { href: "/studio", text: "Sign in to Studio first" })]));
    });
  }

  function setParam(k, v) { if (v === null || v === "") params.delete(k); else params.set(k, v); history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "")); load(); }

  // ---------- page ----------
  function render() {
    charts = []; map = null; mapFitted = false; mapArea = null; clearMapArea = function () {}; dc.chartRegistry.clear();
    var def = D.definition;
    document.title = tr(def.title) + " - Insights";
    app.textContent = "";

    // One row of controls: Live/Test, version, colours. Option text stays short so all three fit a phone.
    var version = el("select", { "aria-label": "Form version", title: "Form version" }, [el("option", { value: "all", text: "All versions", title: "All versions together" })].concat(D.versions.slice().reverse().map(function (v) {
      return el("option", { value: String(v.version), text: "V" + v.version + (v.status === "published" ? "" : " draft") + " · " + v.responses, title: "Version " + v.version + (v.status === "published" ? "" : " (draft)") + ", " + v.responses + " interviews" });
    })));
    version.value = D.allVersions ? "all" : String(D.version);
    version.addEventListener("change", function () { setParam("version", version.value); });
    function dataBtn(label, on, isTest) {
      return el("button", { type: "button", "aria-pressed": String(on), on: { click: function () { if (!on) setParam("test", isTest ? "1" : null); } }, text: label });
    }
    var test = el("div", { class: "dataseg", role: "group", "aria-label": "Which answers" }, [
      dataBtn("Live", !D.test, false),
      dataBtn("Test", !!D.test, true),
    ]);
    var colours = el("select", { "aria-label": "Chart colours", title: "Chart colours" }, Object.keys(PALETTES).map(function (id) { return el("option", { value: id, text: PALETTES[id].name }); }));
    colours.value = paletteId;
    colours.addEventListener("change", function () {
      paletteId = colours.value;
      try { localStorage.setItem("sv-palette", paletteId); } catch (e) {}
      applyPalette();
      charts.forEach(function (c) { if (c.pieChart) c.pieChart.redraw(); });
      if (charts.length && document.getElementById("count")) sync();
    });

    app.append.apply(app, [
      el("h1", { text: tr(def.title) }),
      el("p", { class: "lead", text: ({ interviewer: "Interviewer-led", self: "Self-completed", both: "Respondents and enumerators" }[D.form.mode] || "") + " · /s/" + D.form.id + (D.form.status === "published" ? "" : " · not published yet") }),
      el("div", { class: "controls" }, [test, version, colours]),
      D.test ? el("p", { class: "note", text: "Showing test answers from team members trying the form. They are never mixed with real results." }) : null,
      D.allVersions ? el("p", { class: "note", text: "Answers from all versions are shown together, question by question, using version " + D.version + "'s wording. If a question's wording or answers changed between versions, look at versions separately." }) : null

    ].filter(Boolean));
    if (!D.responses.length) {
      app.append(progressPanel());
      app.append(el("section", { class: "panel" }, [el("h2", { text: "No answers yet" }), el("p", { class: "lead", text: "Charts appear here as interviews are sent." })]));
      return;
    }
    buildDashboard();
  }

  // ---------- progress ----------
  function progressPanel() {
    var c = D.counts;
    var consented = D.responses.length;
    var incomplete = consented - c.complete;
    var stats = el("div", { class: "stats" }, [
      stat(c.total, "interviews received"),
      stat(c.complete, "complete"),
      stat(incomplete, "stopped early"),
      stat(c.refused, "declined consent"),
    ]);
    var panel = el("div", { class: "progress" }, [stats]);
    panel.append(targetsBlock());
    if (D.responses.length) return panel; // with answers, the enumerator list sits in the enumerator chart's tile
    panel = el("section", { class: "panel" }, [el("h2", { text: "Fieldwork progress" })].concat(Array.from(panel.childNodes)));
    if (D.form.mode !== "self" && D.enumerators.length) panel.append(el("h3", { text: "Enumerators" }), enumeratorTable());
    return panel;
  }
  function enumeratorTable() {
      var t = el("table", { class: "plaintable" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "Enumerator" }), el("th", { text: "Interviews" }), el("th", { text: "Last sent" })])])]);
      var tb = el("tbody");
      D.enumerators.forEach(function (e) { tb.append(el("tr", {}, [el("td", { text: e.name + (e.active ? "" : " (code withdrawn)") }), el("td", { text: String(e.responses) }), el("td", { text: fmtDate(e.last) })])); });
      t.append(tb);
      return el("div", { class: "scroll" }, [t]);
  }
  function stat(n, label) { return el("div", { class: "stat" }, [el("strong", { text: String(n) }), el("span", { text: label })]); }

  function targetsBlock() {
    var box = el("div", { class: "targets" });
    var t = D.targets;
    var done = D.responses.filter(function (r) { return r.complete; });
    box.append(el("h3", { text: "Sample targets" }));
    if (!t) {
      box.append(el("p", { class: "hint", text: "Set how many complete interviews you need, overall and by group, to track progress here." }));
    } else {
      box.append(meter("All complete interviews", done.length, t.total));
      if (t.by) {
        var q = D.definition.questions.find(function (x) { return x.id === t.by; });
        var labels = q ? answerLabels(q) : {};
        Object.keys(t.groups).forEach(function (g) {
          var n = done.filter(function (r) { var a = r.a[t.by]; return Array.isArray(a) ? a.indexOf(g) >= 0 : a === g; }).length;
          box.append(meter(labels[g] || g, n, t.groups[g]));
        });
      }
      if (t.calc && t.calc.population) box.append(el("p", { class: "hint", text: "Worked out for a population of " + t.calc.population.toLocaleString() + ", ±" + t.calc.margin + "% margin of error at " + t.calc.confidence + "% confidence." }));
    }
    box.append(el("details", { class: "edit-targets" }, [el("summary", { text: t ? "Change targets" : "Set targets" }), targetsEditor()]));
    return box;
  }
  function meter(label, n, target) {
    var share = target ? Math.min(1, n / target) : 0;
    var bar = el("div", { class: "meter-bar" }, [el("span", { style: "width:" + (share * 100).toFixed(1) + "%" })]);
    return el("div", { class: "meter", role: "group", "aria-label": label + ": " + n + " of " + target }, [
      el("div", { class: "meter-head" }, [el("span", { text: label }), el("strong", { text: n + " of " + target + (n >= target ? " ✓" : "") })]),
      bar,
    ]);
  }

  function targetsEditor() {
    var t = D.targets || { total: 0, by: null, groups: {}, calc: null };
    var calc = t.calc || {};
    var pop = el("input", { type: "number", min: "1", value: calc.population || "", inputmode: "numeric" });
    var margin = el("input", { type: "number", min: "1", max: "20", step: "0.5", value: calc.margin || 5 });
    var conf = el("select", {}, [90, 95, 99].map(function (c) { return el("option", { value: String(c), text: c + "%" }); }));
    conf.value = String(calc.confidence || 95);
    var total = el("input", { type: "number", min: "1", value: t.total || "", inputmode: "numeric" });
    var work = el("button", { type: "button", class: "link", text: "Work out the total from these" });
    var out = el("p", { class: "hint" });
    work.addEventListener("click", function () {
      var N = Number(pop.value), e = Number(margin.value) / 100, z = Z[conf.value];
      if (!N || !e) { out.textContent = "Enter the population and margin of error first."; return; }
      var n0 = (z * z * 0.25) / (e * e);
      var n = Math.ceil(n0 / (1 + (n0 - 1) / N));
      total.value = n;
      out.textContent = "n = Z² × p(1 − p) / e² = " + Math.ceil(n0) + ", adjusted for a population of " + N.toLocaleString() + ": " + n + ". (p = 0.5)";
      fillGroups();
    });
    var splitQs = D.definition.questions.filter(function (q) { return q.type === "one" && (q.options || []).length; });
    var by = el("select", {}, [el("option", { value: "", text: "No split" })].concat(splitQs.map(function (q) { return el("option", { value: q.id, text: (q.role ? "★ " : "") + tr(q.text).slice(0, 60) }); })));
    by.value = t.by || "";
    var groupsBox = el("div", { class: "grid2" });
    function fillGroups(keep) {
      groupsBox.textContent = "";
      var q = splitQs.find(function (x) { return x.id === by.value; });
      if (!q) return;
      var labels = answerLabels(q), ids = answerOrder(q).filter(function (k) { return k !== "other"; });
      ids.forEach(function (k) {
        var v = keep && t.by === q.id && t.groups[k] != null ? t.groups[k] : Math.ceil((Number(total.value) || 0) / ids.length);
        var input = el("input", { type: "number", min: "0", value: v, "data-group": k, inputmode: "numeric" });
        groupsBox.append(el("label", { class: "field" }, [el("span", { text: labels[k] }), input]));
      });
    }
    by.addEventListener("change", function () { fillGroups(false); });
    fillGroups(true);
    var err = el("p", { class: "error", role: "alert", hidden: "" });
    var save = el("button", { type: "button", class: "button", text: "Save targets" });
    save.addEventListener("click", function () {
      err.hidden = true;
      var groups = {};
      groupsBox.querySelectorAll("input").forEach(function (i) { groups[i.dataset.group] = Math.round(Number(i.value) || 0); });
      window.SVBusy.run(save, "Saving…", api("/api/insights/targets", { form: formId, targets: { total: Math.round(Number(total.value) || 0), by: by.value || null, groups: groups, calc: pop.value ? { population: Number(pop.value), margin: Number(margin.value), confidence: Number(conf.value) } : null } })
        .then(function (r) { D.targets = r.targets; render(); })
        .catch(function (e) { err.textContent = e.message; err.hidden = false; }));
    });
    return el("div", { class: "editor-box" }, [
      el("p", { class: "label", text: "Work it out (optional)" }),
      el("div", { class: "grid3" }, [lab("Population size", pop), lab("Margin of error (%)", margin), lab("Confidence", conf)]),
      work, out,
      lab("Total complete interviews needed", total),
      lab("Split the target by", by),
      el("p", { class: "hint", text: "Group targets start as an equal split; change them to match your sampling plan." }),
      groupsBox, err, save,
    ]);
  }
  function lab(text, input) { return el("label", { class: "field" }, [el("span", { text: text }), input]); }

  // ---------- dashboard ----------
  function buildDashboard() {
    var def = D.definition;
    var qById = {};
    def.questions.forEach(function (q) { qById[q.id] = q; });
    var rows = D.responses.map(function (r) {
      return { r: r, day: (r.started || r.received || "").slice(0, 10), e: r.e || "(no enumerator)", done: r.complete ? "Finished" : "Stopped early", lang: r.lang };
    });
    ndx = crossfilter(rows); all = ndx.groupAll(); allRows = rows;
    themeDim = ndx.dimension(function (d) { return d.r.uid; }); themeFilter = null;

    var bar = el("div", { class: "filterbar", role: "region", "aria-label": "Filters" }, [
      el("span", { id: "count", "aria-live": "polite" }),
      iconButton("clear", "Clear filters", '<path d="M3 5h13l-5 6.5V18l-3 2v-8.5z"/><path d="m17 10 4 4M21 10l-4 4"/>', function () { dc.filterAll(); if (mapDim) clearMapArea(); themeFilter = null; if (themeDim) themeDim.filterAll(); dc.redrawAll(); sync(); }),
      iconButton("download", "Download the answers shown, as a spreadsheet (CSV)", '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>', downloadCsv),
      el("div", { id: "chips", "aria-live": "polite" }),
      el("p", { class: "hint", text: "Click any bar, or an answer in a chart's table, to filter every chart. Percentages are of the respondents who answered that question and match your other filters." }),
    ]);
    // Two sections: the collection itself (a mixed-size grid), then one full-width section per question.
    var grid = el("div", { class: "dash", id: "cards" });
    var meta = el("div", { class: "bento" });
    var qlist = el("div", { class: "qlist" });
    var asked = def.questions.filter(function (q) { return q.type !== "consent"; });
    var jump = el("select", { "aria-label": "Jump to a question", on: { change: function (e) { var t = document.getElementById("q-" + e.target.value); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); e.target.value = ""; } } },
      [el("option", { value: "", text: "Jump to a question…" })].concat(def.questions.map(function (q, i) { return q.type === "consent" ? null : el("option", { value: q.id, text: "Q" + (i + 1) + "  " + tr(q.text).slice(0, 70) }); }).filter(Boolean)));
    grid.append(
      el("section", { class: "block", "aria-labelledby": "h-collection" }, [
        el("header", { class: "blockhead" }, [el("h2", { id: "h-collection", text: "The collection" }), el("p", { class: "lead", text: "When, where and by whom the interviews were done, and how many were finished." })]),
        progressPanel(),
        meta,
      ]),
      el("section", { class: "block", "aria-labelledby": "h-questions" }, [
        el("header", { class: "blockhead" }, [el("h2", { id: "h-questions", text: "Questions" }), el("p", { class: "lead", text: asked.length + " questions, in the order they were asked." }), jump]),
        qlist,
      ])
    );
    app.append(bar, grid);
    window.SVAnalysis.init({ rowsFor: function (entry) { return rowsExcept(entry).map(function (d) { return d.r; }); }, setThemeFilter: setThemeFilter, getThemeFilter: function () { return themeFilter; }, D: D, ndx: ndx, el: el, tr: tr, api: api, answerLabels: answerLabels, answerOrder: answerOrder, bar: bar, grid: grid, charts: charts });

    // The collection
    var hasDays = new Set(rows.map(function (x) { return x.day; })).size > 1;
    var hasMap = rows.some(function (x) { return x.r.lat != null; });
    if (hasDays) addDayChart(meta);
    if (hasMap) addMap(meta);
    var mode = D.form.mode;
    if (mode === "interviewer") {
      var en = addSimpleRow(meta, "e", "Interviews by enumerator", "Who sent them", function (d) { return d.e; });
      if (D.enumerators.length) en.side.append(el("details", { class: "datatable" }, [el("summary", { text: "Codes and when each last sent" }), enumeratorTable()]));
    } else {
      // Where answers came from: the tracked link a respondent used, or the enumerator's code.
      var linkOf = function (d) { return d.r.e ? d.r.e + " (enumerator)" : d.r.by === "enumerator" ? "Enumerator" : d.r.l || "Main link"; };
      if (new Set(rows.map(linkOf)).size > 1 || (D.links || []).length) {
        var lk = addSimpleRow(meta, "link", "Link", mode === "both" ? "Answers by the link they came through, and enumerators' interviews by code" : "Answers by the link they came through", linkOf);
        if (mode === "both" && D.enumerators.length) lk.side.append(el("details", { class: "datatable" }, [el("summary", { text: "Codes and when each last sent" }), enumeratorTable()]));
      }
      if (mode === "both") addSimpleRow(meta, "by", "Filled in by", "Respondents on their own phones, or enumerators", function (d) { return d.r.by === "enumerator" ? "Enumerator" : d.r.by === "respondent" ? "Respondent" : "Not recorded"; });
    }
    if (rows.some(function (x) { return x.r.place; })) {
      var countries = new Set(rows.map(function (x) { return x.r.place && x.r.place.country; }).filter(Boolean));
      var names = null; try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { /* older browsers: codes */ }
      var countryName = function (c) { try { return (names && names.of(c)) || c; } catch (e) { return c; } };
      addSimpleRow(meta, "place", "Sent from", "The town, from the phone's network when the answers were sent. It can be wrong: networks often route through a big city, and answers saved offline are placed where they were sent.", function (d) {
        var p = d.r.place; if (!p) return "Not known";
        var town = p.city || p.region || (p.country ? countryName(p.country) : "Not known");
        return countries.size > 1 && p.country && (p.city || p.region) ? town + ", " + countryName(p.country) : town;
      });
    }
    addSimpleRow(meta, "done", "Finished or stopped early", "Interviews stopped early still count for the questions they reached", function (d) { return d.done; });
    if (def.languages.length > 1) addSimpleRow(meta, "lang", "Interview language", "", function (d) { return (def.languageNames && def.languageNames[d.lang]) || d.lang; });

    // One section per question
    def.questions.forEach(function (q, i) {
      var tag = "Q" + (i + 1);
      if (q.type === "consent") return; // only consenting interviews are analysed; refusals are counted under progress
      if (q.type === "text") return addQuotes(qlist, q, tag);
      if (q.type === "number") return addNumber(qlist, q, tag);
      if (q.type === "score") return addScore(qlist, q, tag);
      addAnswers(qlist, q, tag);
    });
    setTimeout(guide, 400);

    dc.chartRegistry.list().forEach(function (c) { c.on("filtered.sync", sync); });
    // Re-render only when the width changes. Height changes (opening "Examples", a filter changing a
    // list) used to re-render every chart, closing whatever was open and feeling like a reload.
    var lastW = grid.clientWidth;
    var ro = new ResizeObserver(function () { if (grid.clientWidth === lastW) return; lastW = grid.clientWidth; clearTimeout(ro.t); ro.t = setTimeout(size, 120); });
    ro.observe(grid);
    size();
  }

  // Every card has the same order, so controls never sit among the figures:
  //   header  - the question, what kind it is, the base (information only)
  //   tools   - the view switch, Reset, map mode (controls only; hidden when there are none)
  //   body    - the chart, pie, table or other view
  //   side    - breakdown table, "Other" answers, AI themes (beside the chart on wide screens)
  function card(grid, title, sub, opts) {
    opts = opts || {};
    var host = el("div", { class: "chart" });
    var reset = el("button", { type: "button", class: "button outline small reset", hidden: "", text: "Clear this filter" });
    var base = el("p", { class: "base" });
    var warn = el("p", { class: "checkfail", role: "alert", hidden: "", text: "These figures didn't match a recount of the raw answers, so they may be wrong. Reload the page; if this stays, tell the team." });
    var head = el("header", { class: "cardhead" }, [el("h3", { text: title }), sub ? el("p", { class: "sub", text: sub }) : null, base, warn]);
    var tools = el("div", { class: "cardtools", role: "group", "aria-label": "Chart controls" }, [reset]);
    var body = el("div", { class: "cardbody" }, [host]);
    var side = el("div", { class: "cardside" });
    var isQ = grid.classList.contains("qlist");
    var c = el("article", { class: "card" + (isQ ? " qsec" : "") + (opts.tile ? " " + opts.tile : "") }, [head, tools, body, side]);
    grid.append(c);
    return { host: host, reset: reset, base: base, warn: warn, tools: tools, body: body, side: side, card: c };
  }

  // A reducer that counts each respondent once, even on several-answer questions, where crossfilter
  // otherwise counts a respondent once per answer they chose.
  function respondentBase(dim, answered) {
    return dim.groupAll().reduce(
      function (p, d) { if (!answered(d)) return p; var k = d.r.uid; p.seen[k] = (p.seen[k] || 0) + 1; if (p.seen[k] === 1) p.n++; return p; },
      function (p, d) { if (!answered(d)) return p; var k = d.r.uid; p.seen[k]--; if (p.seen[k] === 0) { p.n--; delete p.seen[k]; } return p; },
      function () { return { n: 0, seen: {} }; }
    );
  }
  // A group with a fixed list of keys (answers nobody chose still show as 0) and without "no answer".
  function fixedGroup(group, keys) {
    return { all: function () { var m = {}; group.all().forEach(function (g) { m[g.key] = g.value; }); return keys.map(function (k) { return { key: k, value: m[k] || 0 }; }); } };
  }

  // Categorical colours for pie slices, in a fixed order by answer (never by rank), checked for
  // colour-blind separation on white. Every slice also has its name and % in the list beside it.
  // Presets the viewer can pick (saved on this device). Each categorical list passed the
  // colour-blind and lightness checks on white; Colour-blind safe also keeps a pair apart for
  // people with no colour vision by relying on the names and % always shown beside each colour.
  //   cat: answers in fixed order   main/soft/sel: bars, the bar track, picked bars   ramp: ordered answers
  var PALETTES = {
    brand: { name: "Brand", cat: ["#2f7d4a", "#e0892f", "#2a6fb0", "#d4a72c", "#b0365f", "#33a596", "#6a55d6", "#c94a3d"], main: "#1b4e21", soft: "#cfdfd2", sel: "#701011", ramp: ["#86b894", "#0b3d22"] },
    bright: { name: "Bright", cat: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"], main: "#1f63b4", soft: "#d3e3f7", sel: "#c2410c", ramp: ["#9cc4f0", "#0d3f7a"] },
    ocean: { name: "Ocean", cat: ["#1f5f9e", "#e07b39", "#2a9d8f", "#c9a227", "#8e5ea2", "#d1495b", "#3b86d1", "#6c8d3a"], main: "#1f5f9e", soft: "#cddbea", sel: "#b8323f", ramp: ["#9cc3e6", "#0f3a66"] },
    cvd: { name: "Colour-blind safe", cat: ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#56b4e9", "#d55e00", "#b8a200", "#6b4c9a"], main: "#0072b2", soft: "#cce3f0", sel: "#d55e00", ramp: ["#a6cfe8", "#08406b"] },
  };
  var paletteId = "brand";
  try { var savedPal = localStorage.getItem("sv-palette"); if (PALETTES[savedPal]) paletteId = savedPal; } catch (e) {}
  function palette() { return PALETTES[paletteId]; }
  function applyPalette() {
    var P = palette(), r = document.documentElement.style;
    r.setProperty("--viz-main", P.main); r.setProperty("--viz-soft", P.soft); r.setProperty("--viz-sel", P.sel); r.setProperty("--viz-grp", P.cat[2]);
  }
  applyPalette();
  var VIEWS = {
    bars: { name: "Bars", icon: '<path d="M4 6h12M4 12h16M4 18h8"/>' },
    pie: { name: "Pie", icon: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>' },
    stack: { name: "Stacked", icon: '<rect x="3" y="8" width="18" height="8" rx="2"/><path d="M10 8v8M15 8v8"/>' },
    groups: { name: "Groups", icon: '<path d="M4 7h7M4 12h11M4 17h5"/><path d="M18 5v14"/>' },
    summary: { name: "Summary", icon: '<path d="M4 12h3M17 12h3"/><rect x="7" y="8" width="10" height="8" rx="1.5"/><path d="M12 8v8"/>' },
    total: { name: "Running total", icon: '<path d="M4 19 9 13l4 3 7-9"/><path d="M4 19h16"/>' },
    table: { name: "Table", icon: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M3.5 15h17M10 4.5v15"/>' },
  };
  function viewKey(entry) { return "sv-view-" + D.form.id + "-" + (entry.q ? entry.q.id : entry.title); }

  // Each chart can be switched in place between the views that suit it:
  //   one-answer questions with 2-8 answers: Bars, Pie, Stacked, Table
  //   several-answer questions: Bars, Table (a pie or stack would add up to more than 100%)
  //   0-10 ratings: Bars, Groups (0-6, 7-8, 9-10), Table   other ratings and numbers: Bars, Summary, Table
  //   interviews per day: Bars, Running total, Table
  // opts: { pie: order, stack: { order, ordinal }, extra: [view ids], dim, group }
  function registerTable(entry, c, labels, baseFn, opts) {
    opts = opts || {};
    entry.chart = entry.barChart = c; entry.labels = labels; entry.baseFn = baseFn;
    entry.reset.addEventListener("click", function () { entry.chart.filterAll(); dc.redrawAll(); });
    entry.views = ["bars"].concat(opts.pie ? ["pie"] : [], opts.stack ? ["stack"] : [], opts.extra || [], ["table"]);
    entry.pieSpec = opts.pie ? { dim: opts.dim, group: opts.group, order: opts.pie } : null;
    entry.stackSpec = opts.stack || null;
    if (opts.pie || opts.stack) {
      var order = opts.pie || opts.stack.order;
      // Colours follow the answer, never its rank. Ordered answers (scales, age) get one hue, light to dark.
      // Read the preset on every call, so changing it repaints without rebuilding the charts.
      var ordinal = !!(opts.stack && opts.stack.ordinal);
      entry.colourOf = function (k) {
        var P = palette(), i = order.indexOf(k);
        if (i < 0) return "#9aa39c";
        if (ordinal) return d3.quantize(d3.interpolateRgb(P.ramp[0], P.ramp[1]), Math.max(2, order.length))[i];
        return P.cat[i % P.cat.length];
      };
    }
    entry.view = "bars";
    entry.boxes = {};
    entry.views.forEach(function (v) {
      if (v === "bars" || v === "pie") return;
      entry.boxes[v] = el("div", { class: "viewbox view-" + v, hidden: "" });
      entry.body.append(entry.boxes[v]);
    });
    entry.table = entry.boxes.table;
    var seg = el("div", { class: "viewseg", role: "group", "aria-label": "Show as" });
    entry.views.forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v === "bars"), title: VIEWS[v].name, "aria-label": VIEWS[v].name, "data-view": v, on: { click: function () { setView(entry, v, true); } } });
      b.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + VIEWS[v].icon + "</svg>";
      b.append(el("span", { text: VIEWS[v].name }));
      seg.append(b);
    });
    entry.seg = seg;
    entry.tools.prepend(seg);
    charts.push(entry);
    var saved = null; try { saved = localStorage.getItem(viewKey(entry)); } catch (e) {}
    if (saved && saved !== "bars" && entry.views.indexOf(saved) >= 0) entry.startView = saved;
  }

  function setView(entry, v, user, quiet) {
    if (v === entry.view) return;
    var was = entry.chart;
    if (v === "pie" && !entry.pieChart) makePie(entry);
    entry.view = v;
    // Pie has its own chart object; every other view filters through the bar chart. The filter moves
    // with the view, so switching never adds or drops a filter.
    var next = v === "pie" ? entry.pieChart : entry.barChart;
    if (next !== was) {
      var f = was.filters().slice();
      was.filterAll(); next.filterAll();
      f.forEach(function (k) { next.filter(k); });
      entry.chart = next;
    }
    entry.host.hidden = v !== "bars";
    if (entry.pieBox) entry.pieBox.hidden = v !== "pie";
    Object.keys(entry.boxes).forEach(function (k) { entry.boxes[k].hidden = k !== v; });
    entry.seg.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.view === v)); });
    if (user) { try { localStorage.setItem(viewKey(entry), v); } catch (e) {} }
    if (quiet) return; // size() renders everything next
    sizeEntry(entry);
    if (v === "bars" || v === "pie") entry.chart.render();
    dc.redrawAll(); sync();
  }

  function makePie(entry) {
    var P = entry.pieSpec;
    var host = el("div", { class: "chart piechart" });
    var legend = el("ul", { class: "pielegend" });
    entry.pieBox = el("div", { class: "piebox", hidden: "" }, [host, legend]);
    entry.pieLegend = legend;
    entry.host.after(entry.pieBox);
    entry.pieChart = new dc.PieChart(host).dimension(P.dim).group(P.group)
      .colors(entry.colourOf).colorAccessor(function (d) { return d.key; })
      .renderLabel(false).transitionDuration(200)
      .title(function (d) { return (entry.labels[d.key] || d.key) + ": " + d.value + " of " + entry.baseFn() + " respondents (" + pct(d.value, entry.baseFn()) + ")"; });
    entry.pieChart.ordering(function (d) { return P.order.indexOf(d.key); });
    entry.pieChart.on("filtered.sync", sync);
  }

  // The list beside a pie or stacked bar: colour, answer, % and count; tapping filters like a bar.
  function legendList(entry, ul, items, base) {
    var filters = entry.chart.filters();
    ul.textContent = "";
    items.forEach(function (g) {
      var on = filters.indexOf(g.key) >= 0, dim = filters.length && !on;
      ul.append(el("li", {}, [el("button", { type: "button", class: "pieitem" + (dim ? " off" : ""), "aria-pressed": String(on), on: { click: function () { entry.chart.filter(g.key); dc.redrawAll(); } } }, [
        el("span", { class: "sw", style: "background:" + entry.colourOf(g.key) }),
        el("span", { class: "pl", text: entry.labels[g.key] != null ? entry.labels[g.key] : String(g.key) }),
        el("span", { class: "pv", text: pct(g.value, base) }),
        el("span", { class: "pn", text: String(g.value) }),
      ])]));
    });
  }
  function drawPieLegend(entry, base) { legendList(entry, entry.pieLegend, entry.pieSpec.group.all(), base); }

  // Stacked: one bar split into the answers, adding up to 100% of those who answered.
  function drawStack(entry, base) {
    var box = entry.boxes.stack, order = entry.stackSpec.order;
    var m = {}; entry.barChart.group().all().forEach(function (g) { m[g.key] = g.value; });
    var items = order.map(function (k) { return { key: k, value: m[k] || 0 }; });
    var filters = entry.chart.filters();
    var bar = el("div", { class: "stackbar", role: "img", "aria-label": items.map(function (g) { return (entry.labels[g.key] || g.key) + " " + pct(g.value, base); }).join(", ") });
    items.forEach(function (g) {
      if (!g.value) return;
      var share = base ? (100 * g.value) / base : 0, colour = entry.colourOf(g.key);
      var c = d3.rgb(colour), light = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255 > 0.55;
      var seg = el("button", { type: "button", class: "stackseg" + (filters.length && filters.indexOf(g.key) < 0 ? " off" : ""), title: (entry.labels[g.key] || g.key) + ": " + g.value + " of " + base + " (" + pct(g.value, base) + ")", tabindex: "-1",
        style: "flex-basis:" + share + "%;background:" + colour + ";color:" + (light ? "#111611" : "#fff"), on: { click: function () { entry.chart.filter(g.key); dc.redrawAll(); } } },
        share >= 9 ? [el("span", { text: pct(g.value, base) })] : []);
      bar.append(seg);
    });
    var ul = el("ul", { class: "pielegend" });
    box.textContent = "";
    box.append(bar, ul);
    legendList(entry, ul, items, base);
    return items.reduce(function (s, g) { return s + g.value; }, 0);
  }

  // Groups for 0-10 scores: low (0-6), middle (7-8), high (9-10), and the high share minus the low share.
  function drawGroups(entry, base) {
    var vals = rowsExcept(entry).filter(entry.answeredRow).map(entry.valueOf);
    var defs = [{ name: "0 to 6", keys: [0, 1, 2, 3, 4, 5, 6] }, { name: "7 or 8", keys: [7, 8] }, { name: "9 or 10", keys: [9, 10] }];
    var filters = entry.chart.filters().slice().sort(function (a, b) { return a - b; });
    var box = entry.boxes.groups; box.textContent = "";
    var list = el("ul", { class: "grouprows" });
    defs.forEach(function (g) {
      g.n = vals.filter(function (v) { return g.keys.indexOf(v) >= 0; }).length;
      var on = filters.length === g.keys.length && g.keys.every(function (k, i) { return filters[i] === k; });
      var share = vals.length ? (100 * g.n) / vals.length : 0;
      var b = el("button", { type: "button", class: "grouprow", "aria-pressed": String(on), on: { click: function () {
        entry.chart.filterAll(); if (!on) g.keys.forEach(function (k) { entry.chart.filter(k); }); dc.redrawAll();
      } } }, [el("span", { class: "gname", text: g.name }), el("span", { class: "gtrack" }, [el("span", { class: "gbar", style: "width:" + share + "%" })]), el("span", { class: "pv", text: pct(g.n, vals.length) }), el("span", { class: "pn", text: String(g.n) })]);
      list.append(el("li", {}, [b]));
    });
    var net = vals.length ? Math.round((100 * defs[2].n) / vals.length) - Math.round((100 * defs[0].n) / vals.length) : 0;
    box.append(list, el("p", { class: "statline" }, [el("strong", { text: (net > 0 ? "+" : "") + net }), document.createTextNode(" = the share who gave 9 or 10 minus the share who gave 0 to 6 (from −100 to +100). Tap a group to filter.")]));
    return vals.length;
  }

  // Summary for numbers: the middle (median), the middle half, the range and the average, with a box plot.
  function drawSummary(entry, base) {
    var vals = rowsExcept(entry).filter(entry.answeredRow).map(entry.valueOf).sort(d3.ascending);
    var box = entry.boxes.summary; box.textContent = "";
    if (!vals.length) { box.append(el("p", { class: "hint", text: "No answers match these filters." })); return 0; }
    var st = { n: vals.length, min: vals[0], q1: d3.quantile(vals, 0.25), med: d3.quantile(vals, 0.5), q3: d3.quantile(vals, 0.75), max: vals[vals.length - 1], mean: d3.mean(vals) };
    var f = function (v) { return Number.isInteger(v) ? String(v) : v.toFixed(1); };
    var w = Math.max(240, box.clientWidth || entry.body.clientWidth || 320), h = 64, pad = 16;
    var x = d3.scaleLinear().domain(st.min === st.max ? [st.min - 1, st.max + 1] : [st.min, st.max]).range([pad, w - pad]);
    var svg = d3.create("svg").attr("width", w).attr("height", h + 22).attr("class", "boxplot").attr("role", "img")
      .attr("aria-label", "Lowest " + f(st.min) + ", middle half " + f(st.q1) + " to " + f(st.q3) + ", median " + f(st.med) + ", highest " + f(st.max));
    svg.append("line").attr("class", "whisker").attr("x1", x(st.min)).attr("x2", x(st.max)).attr("y1", h / 2).attr("y2", h / 2);
    svg.append("rect").attr("class", "iqr").attr("x", x(st.q1)).attr("width", Math.max(2, x(st.q3) - x(st.q1))).attr("y", h / 2 - 16).attr("height", 32).attr("rx", 4);
    svg.append("line").attr("class", "median").attr("x1", x(st.med)).attr("x2", x(st.med)).attr("y1", h / 2 - 16).attr("y2", h / 2 + 16);
    svg.append("circle").attr("class", "mean").attr("cx", x(st.mean)).attr("cy", h / 2).attr("r", 4).append("title").text("Average " + f(st.mean));
    svg.append("g").attr("class", "axis").attr("transform", "translate(0," + (h + 2) + ")").call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(w / 80))).tickSizeOuter(0));
    var stats = el("dl", { class: "stats-dl" });
    [["Answers", st.n], ["Median (middle)", f(st.med)], ["Middle half", f(st.q1) + " to " + f(st.q3)], ["Average", f(st.mean)], ["Lowest", f(st.min)], ["Highest", f(st.max)]].forEach(function (r) { stats.append(el("div", {}, [el("dt", { text: r[0] }), el("dd", { text: String(r[1]) })])); });
    box.append(svg.node(), stats, el("p", { class: "hint", text: "The box is the middle half of the answers, the line in it the median, the dot the average." }));
    return st.n;
  }

  // Running total of interviews, day by day (follows every filter except the day filter itself).
  function drawTotal(entry, base) {
    var days = entry.days, per = {};
    rowsExcept(entry).forEach(function (d) { per[d.day] = (per[d.day] || 0) + 1; });
    var run = 0, pts = days.map(function (k) { run += per[k] || 0; return { k: k, n: per[k] || 0, total: run }; });
    var box = entry.boxes.total; box.textContent = "";
    var w = Math.max(240, box.clientWidth || entry.body.clientWidth || 320), h = 210, m = { t: 12, r: 12, b: 28, l: 40 };
    var x = d3.scalePoint().domain(days).range([m.l, w - m.r]), y = d3.scaleLinear().domain([0, Math.max(1, run)]).nice().range([h - m.b, m.t]);
    var svg = d3.create("svg").attr("width", w).attr("height", h).attr("class", "runtotal").attr("role", "img").attr("aria-label", run + " interviews by " + entry.labels[days[days.length - 1]]);
    var every = Math.max(1, Math.ceil((days.length * 56) / Math.max(1, w - 52)));
    svg.append("g").attr("class", "axis").attr("transform", "translate(0," + (h - m.b) + ")").call(d3.axisBottom(x).tickValues(days.filter(function (d, i) { return i % every === 0; })).tickFormat(function (k) { return entry.labels[k]; }).tickSizeOuter(0));
    svg.append("g").attr("class", "axis").attr("transform", "translate(" + m.l + ",0)").call(d3.axisLeft(y).ticks(4).tickSizeOuter(0));
    svg.append("path").attr("class", "runline").attr("d", d3.line().x(function (p) { return x(p.k); }).y(function (p) { return y(p.total); })(pts));
    svg.selectAll("circle").data(pts).join("circle").attr("cx", function (p) { return x(p.k); }).attr("cy", function (p) { return y(p.total); }).attr("r", 4)
      .append("title").text(function (p) { return entry.labels[p.k] + ": " + p.total + " so far (" + p.n + " that day)"; });
    box.append(svg.node());
    return run;
  }

  function drawView(entry, base) {
    var v = entry.view;
    if (v === "table") return drawTable(entry, base);
    if (v === "pie") return drawPieLegend(entry, base);
    var n = v === "stack" ? drawStack(entry, base) : v === "groups" ? drawGroups(entry, base) : v === "summary" ? drawSummary(entry, base) : v === "total" ? drawTotal(entry, base) : null;
    // Each of these views counts from the raw answers; it must come to the same base as the chart.
    if (n != null && n !== base) entry.viewMismatch = VIEWS[v].name + " counted " + n + ", base is " + base;
  }

  // Bars are drawn as the share of the base on a fixed 0-100% scale, so a bar's length is its %
  // (drawing counts with an elastic axis made 1 of 2 people fill the whole width).
  function rowChart(entry, dim, group, labels, baseFn, order, opts) {
    var c = new dc.RowChart(entry.host).dimension(dim).group(group).gap(6).fixedBarHeight(26).labelOffsetX(8)
      .valueAccessor(function (d) { var b = baseFn(); return b ? (100 * d.value) / b : 0; })
      .x(d3.scaleLinear().domain([0, 100])).elasticX(false)
      .margins({ top: 0, right: 22, bottom: 22, left: 12 }).transitionDuration(200)
      .keyAccessor(function (d) { return d.key; })
      .label(function (d) { return (labels[d.key] || d.key) + "  ·  " + pct(d.value, baseFn()); })
      .title(function (d) { return (labels[d.key] || d.key) + ": " + d.value + " of " + baseFn() + " respondents (" + pct(d.value, baseFn()) + ")"; });
    if (order) c.ordering(function (d) { return order.indexOf(d.key); }); else c.ordering(function (d) { return -d.value; });
    c.xAxis().tickValues([0, 25, 50, 75, 100]).tickFormat(function (v) { return v + "%"; });
    if (opts) { opts.dim = dim; opts.group = group; }
    registerTable(entry, c, labels, baseFn, opts);
    return c;
  }

  function addSimpleRow(grid, key, title, sub, fn) {
    var dim = ndx.dimension(fn);
    var base = dim.groupAll().reduceCount();
    var entry = card(grid, title, sub);
    entry.kind = "row"; entry.title = title;
    entry.keysOf = fn; entry.answeredRow = function () { return true; };
    var keys = dim.group().all().map(function (g) { return g.key; });
    var whole = keys.length >= 2 && keys.length <= 8 ? keys : null;
    rowChart(entry, dim, dim.group(), {}, function () { return base.value(); }, null, whole ? { pie: whole, stack: { order: whole } } : null);
    return entry;
  }

  function addAnswers(grid, q, tag) {
    var multi = q.type === "many";
    var labels = answerLabels(q);
    var order = answerOrder(q);
    var answered = function (d) { var a = d.r.a[q.id]; return multi ? Array.isArray(a) && a.length > 0 : a != null && a !== ""; };
    var dim = ndx.dimension(function (d) { var a = d.r.a[q.id]; return multi ? (Array.isArray(a) ? a : []) : (a == null || a === "" ? "__none" : a); }, multi);
    var baseG = multi ? respondentBase(dim, answered) : dim.groupAll().reduceSum(function (d) { return answered(d) ? 1 : 0; });
    var baseFn = multi ? function () { return baseG.value().n; } : function () { return baseG.value(); };
    var sub = tag + " · " + (multi ? "several answers allowed; percentages can add up to more than 100%" : q.type === "scale" ? "scale" : q.type === "consent" ? "yes or no" : "one answer");
    var entry = card(grid, tr(q.text), sub, { wide: order.length > 7 });
    entry.title = tr(q.text); entry.q = q; entry.card.dataset.q = q.id; entry.card.id = "q-" + q.id;
    entry.keysOf = function (d) { var a = d.r.a[q.id]; return multi ? (Array.isArray(a) ? a : []) : (a == null || a === "" ? "__none" : a); };
    entry.answeredRow = answered;
    // A pie or a stacked bar only where the parts make a whole: one answer each, at most 8 answers.
    var whole = !multi && order.length >= 2 && order.length <= 8;
    rowChart(entry, dim, fixedGroup(dim.group(), order), labels, baseFn, keepsOrder(q) ? order : null,
      whole ? { pie: order, stack: { order: order, ordinal: q.type === "scale" || q.role === "age" } } : null);
    if (q.other) addOtherList(entry, q);
  }

  function addOtherList(entry, q) {
    var box = el("details", { class: "others" }, [el("summary", { text: "“Other” answers" })]);
    var list = el("ul", { class: "quotes small" });
    box.append(list);
    entry.side.append(box);
    entry.others = { q: q, list: list, summary: box.querySelector("summary") };
    box.append(window.SVAnalysis.attachThemes(entry, q, true));
  }

  function addScore(grid, q, tag) {
    // A rating runs from its own min to max (0 to 10 on older forms).
    var qlo = Number.isInteger(q.min) ? q.min : 0, qhi = Number.isInteger(q.max) ? q.max : 10, lo = qlo, hi = qhi;
    // With all versions together, an older version may have used another range: show every number answered.
    D.responses.forEach(function (r) { var a = r.a[q.id]; if (typeof a === "number" && Number.isInteger(a)) { if (a < lo) lo = a; if (a > hi) hi = a; } });
    var keys = d3.range(lo, hi + 1);
    var dim = ndx.dimension(function (d) { var a = d.r.a[q.id]; return typeof a === "number" ? a : -1; });
    var base = dim.groupAll().reduceSum(function (d) { return typeof d.r.a[q.id] === "number" ? 1 : 0; });
    var mean = dim.groupAll().reduce(function (p, d) { var a = d.r.a[q.id]; if (typeof a === "number") { p.s += a; p.n++; } return p; }, function (p, d) { var a = d.r.a[q.id]; if (typeof a === "number") { p.s -= a; p.n--; } return p; }, function () { return { s: 0, n: 0 }; });
    // The range changed between versions (all versions shown together): the numbers don't share a scale.
    var mixed = D.allVersions && D.ratingRanges && D.ratingRanges[q.id];
    var entry = card(grid, tr(q.text), tag + " · rating from " + qlo + " to " + qhi + "; click a number to filter", { wide: true });
    if (mixed) {
      var said = Object.keys(mixed).map(function (v) { return "version " + v + " " + mixed[v][0] + " to " + mixed[v][1]; }).join(", ");
      entry.card.querySelector(".cardhead").append(el("p", { class: "note mixedscale", text: "This rating's range changed (" + said + "), so a number doesn't mean the same in every version and no average is shown. Pick one version above to compare like with like." }));
    }
    entry.title = tr(q.text); entry.q = q; entry.card.dataset.q = q.id; entry.card.id = "q-" + q.id;
    var labels = {}; keys.forEach(function (k) { labels[k] = String(k); });
    var c = new dc.BarChart(entry.host).dimension(dim).group(fixedGroup(dim.group(), keys))
      .x(d3.scaleBand()).xUnits(dc.units.ordinal).brushOn(false).elasticY(true).barPadding(0.18).outerPadding(0.05)
      .margins({ top: 10, right: 8, bottom: 28, left: 36 }).transitionDuration(200)
      .title(function (d) { return "Score " + d.key + ": " + d.value + " of " + base.value() + " (" + pct(d.value, base.value()) + ")"; });
    c.yAxis().ticks(4);
    c.ordering(function (d) { return d.key; });
    entry.extra = function () { var m = mean.value(); return m.n && !mixed ? "Average " + (m.s / m.n).toFixed(1) + " on " + qlo + " to " + qhi : ""; };
    entry.keysOf = function (d) { var a = d.r.a[q.id]; return typeof a === "number" ? a : -1; };
    entry.answeredRow = function (d) { return typeof d.r.a[q.id] === "number"; };
    entry.valueOf = function (d) { return d.r.a[q.id]; };
    entry.meanCheck = function () { return mean.value(); };
    // Groups (0-6 / 7-8 / 9-10 and the net score) are a 0-10 convention; other ranges get Summary instead.
    registerTable(entry, c, labels, function () { return base.value(); }, { extra: mixed ? [] : lo === 0 && hi === 10 ? ["groups"] : ["summary"] });
  }

  function addNumber(grid, q, tag) {
    var vals = D.responses.map(function (r) { return r.a[q.id]; }).filter(function (v) { return typeof v === "number"; });
    var entry = card(grid, tr(q.text), tag + " · number");
    entry.title = tr(q.text); entry.q = q; entry.card.dataset.q = q.id; entry.card.id = "q-" + q.id;
    if (!vals.length) { entry.base.textContent = "No answers yet."; return; }
    var bins = d3.bin().thresholds(Math.min(10, new Set(vals).size))(vals);
    var keys = bins.map(function (b) { return b.x0; });
    var labels = {}; bins.forEach(function (b, i) { labels[b.x0] = i === bins.length - 1 || b.x1 === b.x0 ? b.x0 + "+" : b.x0 + "–" + (b.x1 - (Number.isInteger(b.x1) ? 1 : 0)); });
    var binOf = function (v) { for (var i = bins.length - 1; i >= 0; i--) if (v >= bins[i].x0) return bins[i].x0; return bins[0].x0; };
    var dim = ndx.dimension(function (d) { var a = d.r.a[q.id]; return typeof a === "number" ? binOf(a) : -Infinity; });
    var base = dim.groupAll().reduceSum(function (d) { return typeof d.r.a[q.id] === "number" ? 1 : 0; });
    entry.keysOf = function (d) { var a = d.r.a[q.id]; return typeof a === "number" ? binOf(a) : -Infinity; };
    entry.answeredRow = function (d) { return typeof d.r.a[q.id] === "number"; };
    entry.valueOf = function (d) { return d.r.a[q.id]; };
    rowChart(entry, dim, fixedGroup(dim.group(), keys), labels, function () { return base.value(); }, keys, { extra: ["summary"] });
  }

  function addDayChart(grid) {
    var dim = ndx.dimension(function (d) { return d.day; });
    var days = [];
    var ks = dim.group().all().map(function (g) { return g.key; }).filter(Boolean).sort();
    for (var t = new Date(ks[0] + "T00:00:00Z"); t <= new Date(ks[ks.length - 1] + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 1)) days.push(t.toISOString().slice(0, 10));
    var base = dim.groupAll().reduceCount();
    var entry = card(grid, "Interviews per day", "By the day the interview started; click days to filter", { tile: "t-day" });
    entry.title = "Day";
    var labels = {}; days.forEach(function (d) { labels[d] = new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }); });
    var c = new dc.BarChart(entry.host).dimension(dim).group(fixedGroup(dim.group(), days))
      .x(d3.scaleBand()).xUnits(dc.units.ordinal).brushOn(false).elasticY(true).barPadding(0.18).outerPadding(0.05)
      .margins({ top: 10, right: 8, bottom: 28, left: 36 }).transitionDuration(200)
      .title(function (d) { return labels[d.key] + ": " + d.value + " interviews"; });
    c.yAxis().ticks(4);
    c.xAxis().tickFormat(function (k) { return labels[k]; });
    entry.days = days;
    c.ordering(function (d) { return d.key; });
    entry.keysOf = function (d) { return d.day; };
    entry.answeredRow = function () { return true; };
    registerTable(entry, c, labels, function () { return base.value(); }, { extra: ["total"] });
  }

  // Drag on the map to draw a box; only interviews inside it are shown everywhere. "Move map" switches
  // the drag back to panning. The zoom buttons work in both modes.
  var clearMapArea = function () {}, mapArea = null;
  function addMap(grid) {
    var self = D.form.mode !== "interviewer";
    var entry = card(grid, self ? "Where answers were given" : "Where interviews took place", self
      ? "From phones whose owners allowed their location, rounded to about 100 m. Drag across the map to show only the answers in that area."
      : "Locations rounded to about 100 m. Drag across the map to show only the interviews in that area.", { tile: "t-map" });
    entry.host.classList.add("map", "selecting");
    mapDim = ndx.dimension(function (d) { return d.r.lat == null ? [999, 999] : [d.r.lat, d.r.lng]; });
    var box = null, selecting = true;
    clearMapArea = function () {
      mapDim.filterAll(); mapArea = null;
      if (box && map) map.removeLayer(box);
      box = null; entry.reset.hidden = true;
    };
    var modeBtn = el("button", { type: "button", class: "link", "aria-pressed": "false", text: "Move map" });
    modeBtn.addEventListener("click", function () {
      selecting = !selecting;
      modeBtn.textContent = selecting ? "Move map" : "Select an area";
      modeBtn.setAttribute("aria-pressed", String(!selecting));
      entry.host.classList.toggle("selecting", selecting);
      if (map) { if (selecting) map.dragging.disable(); else map.dragging.enable(); }
    });
    entry.reset.addEventListener("click", function () { clearMapArea(); dc.redrawAll(); sync(); });
    modeBtn.className = "button outline small";
    entry.tools.prepend(modeBtn);
    setTimeout(function () {
      map = L.map(entry.host, { scrollWheelZoom: false, boxZoom: false, dragging: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
      mapLayer = L.layerGroup().addTo(map);
      var start = null, startPx = null, drawn = null;
      var host = entry.host;
      host.addEventListener("pointerdown", function (e) {
        if (!selecting || e.button !== 0 || e.target.closest(".leaflet-control")) return;
        start = map.mouseEventToLatLng(e); startPx = [e.clientX, e.clientY];
        drawn = L.rectangle([start, start], { color: "#701011", weight: 2, fillColor: "#701011", fillOpacity: 0.08, interactive: false }).addTo(map);
        host.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      host.addEventListener("pointermove", function (e) {
        if (!start) return;
        drawn.setBounds(L.latLngBounds(start, map.mouseEventToLatLng(e)));
      });
      var finish = function (e) {
        if (!start) return;
        var moved = Math.abs(e.clientX - startPx[0]) + Math.abs(e.clientY - startPx[1]) > 8;
        var bounds = L.latLngBounds(start, map.mouseEventToLatLng(e));
        start = null;
        if (!moved || e.type === "pointercancel") { map.removeLayer(drawn); drawn = null; return; } // a click, not a drag
        if (box) map.removeLayer(box);
        box = drawn; drawn = null;
        mapDim.filterFunction(function (p) { return p[0] !== 999 && bounds.contains(p); });
        mapArea = bounds;
        entry.reset.hidden = false;
        dc.redrawAll(); sync();
      };
      host.addEventListener("pointerup", finish);
      host.addEventListener("pointercancel", finish);
      drawMap();
    });
    charts.push({ kind: "map", entry: entry });
  }
  function drawMap() {
    if (!map) return;
    mapLayer.clearLayers();
    var pts = [];
    ndx.allFiltered().forEach(function (d) {
      if (d.r.lat == null) return;
      pts.push([d.r.lat, d.r.lng]);
      L.circleMarker([d.r.lat, d.r.lng], { radius: 6, weight: 2, color: "#ffffff", fillColor: "#1B4E21", fillOpacity: 0.85 }).addTo(mapLayer);
    });
    if (!mapFitted && pts.length) { map.fitBounds(pts, { padding: [24, 24], maxZoom: 15 }); mapFitted = true; }
  }

  function who(r) {
    var parts = [];
    D.definition.questions.forEach(function (q) {
      if (!q.role) return;
      var a = r.a[q.id];
      if (a == null) return;
      var labels = answerLabels(q);
      parts.push(labels[a] || a);
    });
    return parts.join(", ");
  }

  function addQuotes(grid, q, tag) {
    var entry = card(grid, tr(q.text), tag + " · written answers from the respondents matching your filters", {});
    entry.title = tr(q.text); entry.card.id = "q-" + q.id;
    var list = el("ul", { class: "quotes" });
    var more = el("button", { type: "button", class: "link", text: "Show more" });
    entry.host.append(list, more);
    entry.quotes = { q: q, list: list, more: more, shown: 8 };
    entry.side.append(window.SVAnalysis.attachThemes(entry, q, false));
    more.addEventListener("click", function () { entry.quotes.shown += 12; drawQuotes(entry); });
    charts.push({ kind: "quotes", entry: entry });
  }
  function drawQuotes(entry) {
    var Q = entry.quotes;
    var items = ndx.allFiltered().filter(function (d) { var a = d.r.a[Q.q.id]; return typeof a === "string" && a.trim(); });
    Q.list.textContent = "";
    items.slice(-Q.shown).reverse().forEach(function (d) {
      Q.list.append(el("li", {}, [el("q", { text: d.r.a[Q.q.id] }), el("span", { class: "who", text: who(d.r) })]));
    });
    entry.base.textContent = items.length + " written answer" + (items.length === 1 ? "" : "s");
    Q.more.hidden = items.length <= Q.shown;
    if (!items.length) Q.list.append(el("li", { class: "hint", text: "No written answers match these filters." }));
  }

  // ---------- keeping everything in step ----------
  function sync() {
    var n = all.value(), t = ndx.size();
    var count = document.getElementById("count");
    count.textContent = "";
    if (n === t) count.append(el("strong", { text: String(t) }), el("span", { class: "of", text: t === 1 ? " person" : " people" }));
    else count.append(el("strong", { text: String(n) }), el("span", { class: "of", text: " of " + t }));
    count.title = n === t ? "All " + t + " respondents" : n + " of " + t + " respondents match your filters";
    var chips = document.getElementById("chips");
    chips.textContent = "";
    var any = false;
    charts.forEach(function (entry) {
      if (entry.kind === "quotes") return drawQuotes(entry.entry);
      if (entry.kind === "map") { drawMap(); if (mapDim && !entry.entry.reset.hidden) { any = true; chips.append(pill("map", "Map area", null, [], function () { clearMapArea(); dc.redrawAll(); sync(); })); } return; }
      var f = entry.chart.filters();
      entry.reset.hidden = !f.length;
      // One pill per question: its answers stack, and the popover clears them one at a time.
      if (f.length) {
        any = true;
        var vals = pillOrder(entry, f);
        chips.append(pill(entry.card.id || entry.title, entry.title, pillSummary(entry, vals),
          vals.length > 1 ? vals.map(function (v) { return { label: entry.labels[v] || String(v), remove: function () { entry.chart.filter(v); dc.redrawAll(); } }; }) : [],
          function () { entry.chart.filterAll(); dc.redrawAll(); }));
      }
      var base = entry.baseFn();
      entry.base.textContent = "Base: " + base + " respondent" + (base === 1 ? "" : "s") + (entry.extra ? " · " + entry.extra() : "");
      entry.viewMismatch = null;
      drawView(entry, base);
      if (entry.others) drawOthers(entry);
    });
    if (themeFilter) { any = true; chips.append(pill("theme", "Theme", themeFilter.name, [], function () { setThemeFilter(null); })); }
    reopenPop();
    document.getElementById("clear").disabled = !any;
    window.SVAnalysis.update();
    checkAll();
  }

  // ---------- checking the figures while in use ----------
  // After every change, each chart's numbers are recounted straight from the raw answers, by a route
  // that doesn't use crossfilter: which rows pass every filter except the chart's own, then which
  // answers they gave. A chart that disagrees says so on the card (and in the console).
  function keyPass(e, d) {
    var f = e.chart.filters(); if (!f.length) return true;
    var k = e.keysOf(d);
    return Array.isArray(k) ? k.some(function (x) { return f.indexOf(x) >= 0; }) : f.indexOf(k) >= 0;
  }
  function rowsExcept(skip) {
    var active = charts.filter(function (e) { return e !== skip && e.keysOf && e.chart && e.chart.filters().length; });
    return allRows.filter(function (d) {
      if (mapArea && !(d.r.lat != null && mapArea.contains([d.r.lat, d.r.lng]))) return false;
      if (themeFilter && skip !== "theme" && !themeFilter.uids.has(d.r.uid)) return false;
      return active.every(function (e) { return keyPass(e, d); });
    });
  }
  function checkEntry(entry) {
    var rows = rowsExcept(entry).filter(entry.answeredRow);
    var want = {};
    rows.forEach(function (d) { var k = entry.keysOf(d); (Array.isArray(k) ? k : [k]).forEach(function (x) { want[x] = (want[x] || 0) + 1; }); });
    var problems = [];
    if (rows.length !== entry.baseFn()) problems.push("base " + entry.baseFn() + ", recount " + rows.length);
    var seen = {};
    entry.barChart.group().all().forEach(function (g) {
      seen[g.key] = true;
      if ((want[g.key] || 0) !== g.value) problems.push((entry.labels[g.key] || g.key) + ": shown " + g.value + ", recount " + (want[g.key] || 0));
    });
    // (object keys are strings either way, so numbers and text answers compare alike)
    Object.keys(want).forEach(function (k) { if (!seen[k]) problems.push((entry.labels[k] || k) + ": " + want[k] + " answers not shown"); });
    if (entry.meanCheck) {
      var m = entry.meanCheck(), vals = rows.map(entry.valueOf);
      var mean = vals.length ? d3.mean(vals) : 0, shownMean = m.n ? m.s / m.n : 0;
      if (Math.abs(mean - shownMean) > 1e-9 || m.n !== vals.length) problems.push("average shown " + shownMean.toFixed(2) + ", recount " + mean.toFixed(2));
    }
    if (entry.viewMismatch) problems.push(entry.viewMismatch);
    return problems;
  }
  function checkAll() {
    checks.runs++; checks.failures = [];
    var total = rowsExcept(null).length;
    if (total !== all.value()) checks.failures.push({ chart: "Respondent count", problems: ["shown " + all.value() + ", recount " + total] });
    if (map && mapLayer) { var pts = rowsExcept(null).filter(function (d) { return d.r.lat != null; }).length, drawn = mapLayer.getLayers().length; if (pts !== drawn) checks.failures.push({ chart: "Map", problems: ["points " + drawn + ", recount " + pts] }); }
    charts.forEach(function (entry) {
      if (!entry.keysOf || !entry.barChart) return;
      var problems = checkEntry(entry);
      entry.warn.hidden = !problems.length;
      if (problems.length) checks.failures.push({ chart: entry.title, problems: problems });
    });
    if (checks.failures.length) console.error("Insights figures didn't match a recount:", checks.failures);
    window.SVChecks = { runs: checks.runs, charts: charts.filter(function (e) { return e.keysOf; }).length, failures: checks.failures };
  }

  // A theme from the AI grouping can filter the whole page to the respondents it holds.
  function setThemeFilter(t) {
    if (!t || (themeFilter && themeFilter.id === t.id)) { themeFilter = null; themeDim.filterAll(); }
    else { themeFilter = { id: t.id, name: t.name, uids: new Set(t.uids) }; themeDim.filterFunction(function (u) { return themeFilter.uids.has(u); }); }
    dc.redrawAll(); sync();
  }
  // First visit: a short tour (app/lib/tour.ts, bundled as SVGuide), shown once per browser.
  function guide() {
    if (!window.SVGuide) return;
    window.SVGuide.run("insights", [
      { title: "Welcome to Insights", text: "This page turns a form's answers into charts. Nothing here changes the answers, so explore freely." },
      { target: "#app .controls", title: "Which answers", text: "Live shows real interviews; Test shows answers your team gave while trying the form - they are never mixed. Then pick a form version and chart colours." },
      { target: "#app .filterbar", title: "Tap to filter", text: "Tap any bar, for example “Women”, and every chart updates to show only those people. Your filters appear here; the funnel button clears them and the arrow downloads what you see." },
      { target: "#app .segtabs", title: "Three ways to look", text: "Charts shows every question. What's related finds questions whose answers tend to go together. Models looks at several questions at once." },
      { target: function () { return document.querySelector("#cards .qsec"); }, title: "One section per question", text: "Each question has its answers as bars; the switch above a chart shows them as a pie or a table instead. “Break down by” splits them by another question, such as age group or camp." },
    ], { label: "Insights tour", doneLabel: "Start exploring" });
  }
  // Round icon buttons keep the filter bar on one line; the name is the label and the tooltip.
  function iconButton(id, label, paths, onClick) {
    var b = el("button", { type: "button", id: id, class: "iconbtn", "aria-label": label, title: label, on: { click: onClick } });
    b.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + paths + "</svg>";
    return b;
  }
  function short(s) { s = String(s || ""); return s.length > 32 ? s.slice(0, 30) + "…" : s; }
  // ---------- filter pills ----------
  // A question's chosen answers in answer order (ratings by number).
  function pillOrder(entry, vals) {
    var q = entry.q;
    if (q && q.type === "score") return vals.slice().sort(function (a, b) { return Number(a) - Number(b); });
    if (q) { var o = answerOrder(q).map(String); return vals.slice().sort(function (a, b) { return o.indexOf(String(a)) - o.indexOf(String(b)); }); }
    return vals.slice();
  }
  // What a pill shows: one answer; neighbouring rating numbers as a range ("0–6", "0–2, 4–6");
  // otherwise up to two answers and "+n".
  function pillSummary(entry, vals) {
    var lab = function (v) { return entry.labels[v] || String(v); };
    if (vals.length === 1) return lab(vals[0]);
    if (entry.q && entry.q.type === "score" && vals.every(function (v) { return Number.isInteger(Number(v)); })) {
      var runs = [];
      vals.map(Number).forEach(function (n) { var r = runs[runs.length - 1]; if (r && n === r[1] + 1) r[1] = n; else runs.push([n, n]); });
      var parts = runs.map(function (r) { return r[0] === r[1] ? String(r[0]) : r[0] + "–" + r[1]; });
      return parts.length > 3 ? parts.slice(0, 2).join(", ") + " +" + (parts.length - 2) : parts.join(", ");
    }
    return vals.length <= 2 ? vals.map(lab).join(", ") : lab(vals[0]) + ", " + lab(vals[1]) + " +" + (vals.length - 2);
  }
  var popKey = null, popTimer = null, hoverable = window.matchMedia && matchMedia("(hover: hover)").matches;
  function pill(key, name, value, answers, onClear) {
    var label = name + (value ? ": " + value : "");
    var many = answers.length > 1;
    var body = el(many ? "button" : "span", many ? { type: "button", class: "fpbody", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": label + ". " + answers.length + " answers; open to remove one", title: name } : { class: "fpbody", title: name }, [
      el("span", { class: "fpq", text: name }), value ? el("span", { class: "fpv", text: value }) : null].filter(Boolean));
    var x = el("button", { type: "button", class: "fpx", "aria-label": "Remove filter " + label, on: { click: onClear } }, [el("span", { "aria-hidden": "true", text: "✕" })]);
    var p = el("span", { class: "fpill" + (many ? " many" : "") }, [body, x]);
    p.dataset.key = key;
    if (!many) return p;
    var pop = el("div", { class: "fpop", role: "dialog", "aria-label": name, hidden: "" }, [
      el("p", { class: "fpoph", text: name }),
      el("div", { class: "fptoks" }, answers.map(function (a) {
        return el("button", { type: "button", class: "fptok", "aria-label": "Remove " + a.label, on: { click: function () { popKey = key; a.remove(); } } }, [el("span", { text: a.label }), el("span", { class: "fpti", "aria-hidden": "true", text: "✕" })]);
      })),
    ]);
    p.append(pop);
    body.addEventListener("click", function () { if (pop.hidden) openPop(p); else closePop(true); });
    if (hoverable) {
      p.addEventListener("mouseenter", function () { clearTimeout(popTimer); openPop(p); });
      p.addEventListener("mouseleave", function () { clearTimeout(popTimer); popTimer = setTimeout(function () { if (!p.contains(document.activeElement)) closePop(); }, 180); });
    }
    return p;
  }
  function openPop(p) {
    document.querySelectorAll(".fpill .fpop:not([hidden])").forEach(function (o) { if (!p.contains(o)) { o.hidden = true; o.parentNode.querySelector(".fpbody").setAttribute("aria-expanded", "false"); } });
    var pop = p.querySelector(".fpop");
    popKey = p.dataset.key; pop.hidden = false; pop.style.left = "0px"; pop.classList.remove("up");
    p.querySelector(".fpbody").setAttribute("aria-expanded", "true");
    // Keep it inside the screen.
    var r = pop.getBoundingClientRect(), W = document.documentElement.clientWidth;
    if (r.right > W - 12) pop.style.left = Math.max(12 - p.getBoundingClientRect().left, W - 12 - r.right) + "px";
    // Open upwards when the bottom of the screen (or the phone's bottom bar) would cover it.
    var nav = document.querySelector(".tabbar, .bottomnav, nav.dock"), limit = innerHeight - (nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect().height + 16 : 12);
    if (r.bottom > limit && p.getBoundingClientRect().top - r.height - 6 > 8) pop.classList.add("up");
  }
  function closePop(focusBody) {
    var open = document.querySelector(".fpill .fpop:not([hidden])");
    popKey = null;
    if (!open) return;
    open.hidden = true;
    var b = open.parentNode.querySelector(".fpbody");
    b.setAttribute("aria-expanded", "false");
    if (focusBody) b.focus({ preventScroll: true });
  }
  // The pills are redrawn after every change: keep the popover open on the question being edited.
  function reopenPop() {
    if (!popKey) return;
    var p = Array.prototype.find.call(document.querySelectorAll(".fpill.many"), function (x) { return x.dataset.key === popKey; });
    if (p) { openPop(p); var t = p.querySelector(".fptok"); if (t && document.activeElement === document.body) t.focus({ preventScroll: true }); } else popKey = null;
  }
  document.addEventListener("click", function (e) { if (!e.target.closest || !e.target.closest(".fpill")) { if (document.querySelector(".fpill .fpop:not([hidden])")) closePop(); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && document.querySelector(".fpill .fpop:not([hidden])")) closePop(true); });

  // The table view: the same numbers as the chart, and keyboard-friendly filtering.
  function drawTable(entry, base) {
    if (entry.view !== "table") return;
    var t = el("table", { class: "plaintable" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "Answer" }), el("th", { text: "Respondents" }), el("th", { text: "%" })])])]);
    var tb = el("tbody");
    var filters = entry.chart.filters();
    entry.barChart.group().all().forEach(function (g) {
      var on = filters.indexOf(g.key) >= 0;
      var b = el("button", { type: "button", class: "link", "aria-pressed": String(on), text: (entry.labels[g.key] != null ? entry.labels[g.key] : g.key), on: { click: function () { entry.chart.filter(g.key); dc.redrawAll(); } } });
      tb.append(el("tr", {}, [el("td", {}, [b]), el("td", { text: String(g.value) }), el("td", { text: pct(g.value, base) })]));
    });
    t.append(tb);
    entry.table.textContent = "";
    entry.table.append(el("div", { class: "scroll" }, [t]));
  }
  function drawOthers(entry) {
    var O = entry.others, key = O.q.id + "_other";
    var items = rowsExcept(entry).map(function (d) { return d.r.a[key]; }).filter(function (v) { return typeof v === "string" && v.trim(); });
    O.summary.textContent = "“Other” answers (" + items.length + ")";
    O.list.textContent = "";
    var counts = {};
    items.forEach(function (v) { var k = v.trim().toLowerCase(); counts[k] = counts[k] || { text: v.trim(), n: 0 }; counts[k].n++; });
    Object.values(counts).sort(function (a, b) { return b.n - a.n; }).slice(0, 40).forEach(function (c) { O.list.append(el("li", { text: c.text + (c.n > 1 ? " (" + c.n + ")" : "") })); });
  }

  function sizeEntry(entry) {
    if (!entry.chart || (entry.view !== "bars" && entry.view !== "pie")) return;
    if (entry.view === "pie") {
      var pw = entry.pieBox.clientWidth, d = Math.max(140, Math.min(240, pw < 520 ? pw : pw * 0.45));
      entry.pieChart.width(d).height(d).radius(d / 2 - 4).innerRadius(d * 0.28);
      return;
    }
    var c = entry.barChart, w = entry.host.clientWidth;
    // A fixed 0-100% scale isn't stretched to the width by dc itself, so set its range here.
    if (c instanceof dc.RowChart) c.width(w).height(c.group().all().length * 32 + 26).x(d3.scaleLinear().domain([0, 100]).range([0, Math.max(0, w - 34)]));
    else c.width(w).height(210);
    // Thin out date labels so they never overlap: about one per 56px.
    if (entry.days) { var every = Math.max(1, Math.ceil((entry.days.length * 56) / Math.max(1, w - 44))); c.xAxis().tickValues(entry.days.filter(function (d, i) { return i % every === 0; })); }
  }
  function size() {
    // The page may have been rebuilt with no answers (no dashboard) since this was scheduled.
    if (!document.getElementById("count")) return;
    charts.forEach(function (entry) {
      if (entry.startView) { var v = entry.startView; entry.startView = null; setView(entry, v, false, true); }
      sizeEntry(entry);
    });
    dc.renderAll();
    if (map) map.invalidateSize();
    sync();
  }

  // ---------- CSV of the respondents currently shown ----------
  function downloadCsv() {
    var def = D.definition;
    var head = ["interview_id", "version", "language", "enumerator", "link", "filled_by", "started", "finished", "complete", "lat", "lng", "location_from", "country", "region", "town"];
    def.questions.forEach(function (q) { head.push(q.id); if (q.other) head.push(q.id + "_other"); });
    var lines = [head];
    ndx.allFiltered().forEach(function (d) {
      var r = d.r;
      var pl = r.place || {};
      var row = [r.uid, r.v, r.lang, r.e || "", r.e ? "" : r.l || (r.by === "respondent" ? "Main link" : ""), r.by || "", r.started || "", r.finished || "", r.complete ? "yes" : "no", r.lat == null ? "" : r.lat, r.lng == null ? "" : r.lng,
        r.geo === "device" ? "phone location" : r.geo === "network" ? "network" : "", pl.country || "", pl.region || "", pl.city || ""];
      def.questions.forEach(function (q) {
        var a = r.a[q.id], labels = answerLabels(q);
        row.push(a == null ? "" : Array.isArray(a) ? a.map(function (x) { return labels[x] || x; }).join("; ") : (labels[a] != null && hasOptions(q) || q.type === "consent" ? labels[a] || a : a));
        if (q.other) row.push(r.a[q.id + "_other"] || "");
      });
      lines.push(row);
    });
    var csv = "﻿" + lines.map(function (l) { return l.map(function (v) { v = String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(","); }).join("\r\n");
    var a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: formId + (D.test ? "-test" : "") + "-" + new Date().toISOString().slice(0, 10) + ".csv" });
    document.body.append(a); a.click(); a.remove();
  }

  if (!formId) app.textContent = "Open Insights from Studio.";
  else load();
})();
