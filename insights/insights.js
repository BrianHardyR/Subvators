// Insights: live fieldwork progress and a click-to-filter dashboard for one form.
// crossfilter holds the answers in the browser; dc.js draws charts that filter each other.
(function () {
  "use strict";

  var app = document.getElementById("app");
  var formId = decodeURIComponent((location.pathname.split("/")[2] || "").trim());
  var params = new URLSearchParams(location.search);
  var D = null;          // data from /api/insights/data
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
  // Through the shared data layer (studio/data.js). AI requests change nothing stored, so they leave the cache alone.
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
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !/input|textarea|select/i.test(document.activeElement.tagName) && !document.querySelector("dialog[open]")) { e.preventDefault(); location.href = "/studio#search"; }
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
    charts = []; map = null; mapFitted = false; clearMapArea = function () {}; dc.chartRegistry.clear();
    var def = D.definition;
    document.title = tr(def.title) + " - Insights";
    app.textContent = "";

    var version = el("select", { "aria-label": "Form version" }, [el("option", { value: "all", text: "All versions together" })].concat(D.versions.slice().reverse().map(function (v) {
      return el("option", { value: String(v.version), text: "Version " + v.version + (v.status === "published" ? "" : " (draft)") + " · " + v.responses + " interviews" });
    })));
    version.value = D.allVersions ? "all" : String(D.version);
    version.addEventListener("change", function () { setParam("version", version.value); });
    var test = el("label", { class: "check" }, [el("input", { type: "checkbox", checked: D.test, on: { change: function (e) { setParam("test", e.target.checked ? "1" : null); } } }), el("span", { text: "Show test answers instead" })]);

    app.append.apply(app, [
      el("h1", { text: tr(def.title) }),
      el("p", { class: "lead", text: (D.form.mode === "interviewer" ? "Interviewer-led" : "Self-completed") + " · /s/" + D.form.id + (D.form.status === "published" ? "" : " · not published yet") }),
      el("div", { class: "controls" }, [version, test]),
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
    if (D.form.mode === "interviewer" && D.enumerators.length) panel.append(el("h3", { text: "Enumerators" }), enumeratorTable());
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
    ndx = crossfilter(rows); all = ndx.groupAll();

    var bar = el("div", { class: "filterbar", role: "region", "aria-label": "Filters" }, [
      el("span", { id: "count", "aria-live": "polite" }),
      iconButton("clear", "Clear filters", '<path d="M3 5h13l-5 6.5V18l-3 2v-8.5z"/><path d="m17 10 4 4M21 10l-4 4"/>', function () { dc.filterAll(); if (mapDim) clearMapArea(); dc.redrawAll(); sync(); }),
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
    window.SVAnalysis.init({ D: D, ndx: ndx, el: el, tr: tr, api: api, answerLabels: answerLabels, answerOrder: answerOrder, bar: bar, grid: grid, charts: charts });

    // The collection
    var hasDays = new Set(rows.map(function (x) { return x.day; })).size > 1;
    var hasMap = rows.some(function (x) { return x.r.lat != null; });
    if (hasDays) addDayChart(meta);
    if (hasMap) addMap(meta);
    if (D.form.mode === "interviewer") {
      var en = addSimpleRow(meta, "e", "Interviews by enumerator", "Who sent them", function (d) { return d.e; });
      if (D.enumerators.length) en.card.append(el("details", { class: "datatable" }, [el("summary", { text: "Codes and when each last sent" }), enumeratorTable()]));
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
    var ro = new ResizeObserver(function () { clearTimeout(ro.t); ro.t = setTimeout(size, 120); });
    ro.observe(grid);
    size();
  }

  function card(grid, title, sub, opts) {
    opts = opts || {};
    var host = el("div", { class: "chart" });
    var reset = el("button", { type: "button", class: "link reset", text: "Reset", hidden: "" });
    var base = el("p", { class: "base" });
    var isQ = grid.classList.contains("qlist");
    var head = [reset, el("h3", { text: title }), sub ? el("p", { class: "sub", text: sub }) : null, base];
    var c = isQ
      ? el("article", { class: "card qsec" }, [el("div", { class: "qtop" }, head), host])
      : el("article", { class: "card" + (opts.tile ? " " + opts.tile : "") }, head.concat([host]));
    grid.append(c);
    return { host: host, reset: reset, base: base, card: c };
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
  var PALETTE = ["#2f7d4a", "#e0892f", "#2a6fb0", "#d4a72c", "#b0365f", "#33a596", "#6a55d6", "#c94a3d"];
  var VIEW_ICONS = {
    bars: '<path d="M4 6h12M4 12h16M4 18h8"/>',
    pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M3.5 15h17M10 4.5v15"/>',
  };
  var VIEW_NAMES = { bars: "Bars", pie: "Pie", table: "Table" };
  function viewKey(entry) { return "sv-view-" + D.form.id + "-" + (entry.q ? entry.q.id : entry.title); }

  // Each chart can be shown as bars, a pie (one-answer questions with up to 8 answers) or a table,
  // switched in place. pie: { dim, group, order } when a pie makes sense.
  function registerTable(entry, c, labels, baseFn, pie) {
    entry.table = el("div", { class: "viewtable", hidden: "" });
    entry.host.after(entry.table);
    entry.chart = entry.barChart = c; entry.labels = labels; entry.baseFn = baseFn;
    entry.reset.addEventListener("click", function () { entry.chart.filterAll(); dc.redrawAll(); });
    entry.views = ["bars"].concat(pie ? ["pie"] : [], ["table"]);
    entry.pieSpec = pie || null;
    entry.view = "bars";
    var seg = el("div", { class: "viewseg", role: "group", "aria-label": "Show as" });
    entry.views.forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v === "bars"), title: VIEW_NAMES[v], "data-view": v, on: { click: function () { setView(entry, v, true); } } });
      b.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + VIEW_ICONS[v] + "</svg>";
      b.append(el("span", { text: VIEW_NAMES[v] }));
      seg.append(b);
    });
    entry.seg = seg;
    entry.base.after(seg);
    charts.push(entry);
    var saved = null; try { saved = localStorage.getItem(viewKey(entry)); } catch (e) {}
    if (saved && saved !== "bars" && entry.views.indexOf(saved) >= 0) entry.startView = saved;
  }

  function setView(entry, v, user, quiet) {
    if (v === entry.view) return;
    var was = entry.chart;
    if (v === "pie" && !entry.pieChart) makePie(entry);
    entry.view = v;
    // The filter moves with the view, so switching never adds or drops a filter.
    var next = v === "pie" ? entry.pieChart : v === "bars" ? entry.barChart : was;
    if (next !== was) {
      var f = was.filters().slice();
      was.filterAll(); next.filterAll();
      f.forEach(function (k) { next.filter(k); });
      entry.chart = next;
    }
    entry.host.hidden = v !== "bars";
    if (entry.pieBox) entry.pieBox.hidden = v !== "pie";
    entry.table.hidden = v !== "table";
    entry.seg.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.view === v)); });
    if (user) { try { localStorage.setItem(viewKey(entry), v); } catch (e) {} }
    if (quiet) return; // size() renders everything next
    sizeEntry(entry);
    if (v !== "table") entry.chart.render();
    dc.redrawAll(); sync();
  }

  function makePie(entry) {
    var P = entry.pieSpec;
    var host = el("div", { class: "chart piechart" });
    var legend = el("ul", { class: "pielegend" });
    entry.pieBox = el("div", { class: "piebox", hidden: "" }, [host, legend]);
    entry.pieLegend = legend;
    entry.host.after(entry.pieBox);
    var colour = d3.scaleOrdinal().domain(P.order).range(PALETTE);
    entry.pieColour = colour;
    entry.pieChart = new dc.PieChart(host).dimension(P.dim).group(P.group)
      .colors(colour).colorAccessor(function (d) { return d.key; })
      .renderLabel(false).transitionDuration(200)
      .title(function (d) { return (entry.labels[d.key] || d.key) + ": " + d.value + " of " + entry.baseFn() + " respondents (" + pct(d.value, entry.baseFn()) + ")"; });
    entry.pieChart.ordering(function (d) { return P.order.indexOf(d.key); });
    entry.pieChart.on("filtered.sync", sync);
  }

  // The list beside a pie: colour, answer, % and count; tapping filters like tapping a slice.
  function drawPieLegend(entry, base) {
    if (!entry.pieLegend || entry.view !== "pie") return;
    var filters = entry.chart.filters();
    entry.pieLegend.textContent = "";
    entry.pieSpec.group.all().forEach(function (g) {
      var on = filters.indexOf(g.key) >= 0, dim = filters.length && !on;
      var b = el("button", { type: "button", class: "pieitem" + (dim ? " off" : ""), "aria-pressed": String(on), on: { click: function () { entry.chart.filter(g.key); dc.redrawAll(); } } }, [
        el("span", { class: "sw", style: "background:" + entry.pieColour(g.key) }),
        el("span", { class: "pl", text: entry.labels[g.key] != null ? entry.labels[g.key] : g.key }),
        el("span", { class: "pv", text: pct(g.value, base) }),
        el("span", { class: "pn", text: String(g.value) }),
      ]);
      entry.pieLegend.append(el("li", {}, [b]));
    });
  }

  // Bars are drawn as the share of the base on a fixed 0-100% scale, so a bar's length is its %
  // (drawing counts with an elastic axis made 1 of 2 people fill the whole width).
  function rowChart(entry, dim, group, labels, baseFn, order, pie) {
    var c = new dc.RowChart(entry.host).dimension(dim).group(group).gap(6).fixedBarHeight(26).labelOffsetX(8)
      .valueAccessor(function (d) { var b = baseFn(); return b ? (100 * d.value) / b : 0; })
      .x(d3.scaleLinear().domain([0, 100])).elasticX(false)
      .margins({ top: 0, right: 22, bottom: 22, left: 12 }).transitionDuration(200)
      .keyAccessor(function (d) { return d.key; })
      .label(function (d) { return (labels[d.key] || d.key) + "  ·  " + pct(d.value, baseFn()); })
      .title(function (d) { return (labels[d.key] || d.key) + ": " + d.value + " of " + baseFn() + " respondents (" + pct(d.value, baseFn()) + ")"; });
    if (order) c.ordering(function (d) { return order.indexOf(d.key); }); else c.ordering(function (d) { return -d.value; });
    c.xAxis().tickValues([0, 25, 50, 75, 100]).tickFormat(function (v) { return v + "%"; });
    registerTable(entry, c, labels, baseFn, pie ? { dim: dim, group: group, order: pie } : null);
    return c;
  }

  function addSimpleRow(grid, key, title, sub, fn) {
    var dim = ndx.dimension(fn);
    var base = dim.groupAll().reduceCount();
    var entry = card(grid, title, sub);
    entry.kind = "row"; entry.title = title;
    var keys = dim.group().all().map(function (g) { return g.key; });
    rowChart(entry, dim, dim.group(), {}, function () { return base.value(); }, null, keys.length >= 2 && keys.length <= 8 ? keys : null);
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
    // A pie only where the slices make a whole: one answer each, at most 8 answers.
    var pie = !multi && order.length >= 2 && order.length <= 8 ? order : null;
    rowChart(entry, dim, fixedGroup(dim.group(), order), labels, baseFn, keepsOrder(q) ? order : null, pie);
    if (q.other) addOtherList(entry, q);
  }

  function addOtherList(entry, q) {
    var box = el("details", { class: "others" }, [el("summary", { text: "“Other” answers" })]);
    var list = el("ul", { class: "quotes small" });
    box.append(list);
    entry.card.append(box);
    entry.others = { q: q, list: list, summary: box.querySelector("summary") };
    box.append(window.SVAnalysis.attachThemes(entry, q, true));
  }

  function addScore(grid, q, tag) {
    var keys = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    var dim = ndx.dimension(function (d) { var a = d.r.a[q.id]; return typeof a === "number" ? a : -1; });
    var base = dim.groupAll().reduceSum(function (d) { return typeof d.r.a[q.id] === "number" ? 1 : 0; });
    var mean = dim.groupAll().reduce(function (p, d) { var a = d.r.a[q.id]; if (typeof a === "number") { p.s += a; p.n++; } return p; }, function (p, d) { var a = d.r.a[q.id]; if (typeof a === "number") { p.s -= a; p.n--; } return p; }, function () { return { s: 0, n: 0 }; });
    var entry = card(grid, tr(q.text), tag + " · score from 0 to 10; click scores to filter", { wide: true });
    entry.title = tr(q.text); entry.q = q; entry.card.dataset.q = q.id; entry.card.id = "q-" + q.id;
    var labels = {}; keys.forEach(function (k) { labels[k] = String(k); });
    var c = new dc.BarChart(entry.host).dimension(dim).group(fixedGroup(dim.group(), keys))
      .x(d3.scaleBand()).xUnits(dc.units.ordinal).brushOn(false).elasticY(true).barPadding(0.18).outerPadding(0.05)
      .margins({ top: 10, right: 8, bottom: 28, left: 36 }).transitionDuration(200)
      .title(function (d) { return "Score " + d.key + ": " + d.value + " of " + base.value() + " (" + pct(d.value, base.value()) + ")"; });
    c.yAxis().ticks(4);
    c.ordering(function (d) { return d.key; });
    entry.extra = function () { var m = mean.value(); return m.n ? "Average " + (m.s / m.n).toFixed(1) + " out of 10" : ""; };
    registerTable(entry, c, labels, function () { return base.value(); });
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
    rowChart(entry, dim, fixedGroup(dim.group(), keys), labels, function () { return base.value(); }, keys);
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
    registerTable(entry, c, labels, function () { return base.value(); });
  }

  // Drag on the map to draw a box; only interviews inside it are shown everywhere. "Move map" switches
  // the drag back to panning. The zoom buttons work in both modes.
  var clearMapArea = function () {};
  function addMap(grid) {
    var entry = card(grid, "Where interviews took place", "Locations rounded to about 100 m. Drag across the map to show only the interviews in that area.", { tile: "t-map" });
    entry.host.classList.add("map", "selecting");
    mapDim = ndx.dimension(function (d) { return d.r.lat == null ? [999, 999] : [d.r.lat, d.r.lng]; });
    var box = null, selecting = true;
    clearMapArea = function () {
      mapDim.filterAll();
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
    entry.card.append(el("div", { class: "maptools" }, [modeBtn]));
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
    entry.card.append(window.SVAnalysis.attachThemes(entry, q, false));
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
      if (entry.kind === "map") { drawMap(); if (mapDim && !entry.entry.reset.hidden) { any = true; chips.append(chip("Map area", function () { clearMapArea(); dc.redrawAll(); sync(); })); } return; }
      var f = entry.chart.filters();
      entry.reset.hidden = !f.length;
      f.forEach(function (v) {
        any = true;
        chips.append(chip(short(entry.title) + ": " + (entry.labels[v] || v), function () { entry.chart.filter(v); dc.redrawAll(); }));
      });
      var base = entry.baseFn();
      entry.base.textContent = "Base: " + base + " respondent" + (base === 1 ? "" : "s") + (entry.extra ? " · " + entry.extra() : "");
      drawTable(entry, base);
      drawPieLegend(entry, base);
      if (entry.others) drawOthers(entry);
    });
    document.getElementById("clear").disabled = !any;
    window.SVAnalysis.update();
  }
  // First visit: a short tour (studio/guide.js), shown once per browser.
  function guide() {
    if (!window.SVGuide) return;
    window.SVGuide.run("insights", [
      { title: "Welcome to Insights", text: "This page turns a form's answers into charts. Nothing here changes the answers, so explore freely." },
      { target: "#app .controls", title: "Which answers", text: "Pick a version of the form, or look at the test answers your team gave while trying it. Test answers are never mixed with real ones." },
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
  function chip(text, onRemove) { return el("button", { type: "button", class: "fchip", "aria-label": "Remove filter " + text, on: { click: onRemove } }, [el("span", { text: text }), el("span", { "aria-hidden": "true", text: " ✕" })]); }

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
    var items = ndx.allFiltered().map(function (d) { return d.r.a[key]; }).filter(function (v) { return typeof v === "string" && v.trim(); });
    O.summary.textContent = "“Other” answers (" + items.length + ")";
    O.list.textContent = "";
    var counts = {};
    items.forEach(function (v) { var k = v.trim().toLowerCase(); counts[k] = counts[k] || { text: v.trim(), n: 0 }; counts[k].n++; });
    Object.values(counts).sort(function (a, b) { return b.n - a.n; }).slice(0, 40).forEach(function (c) { O.list.append(el("li", { text: c.text + (c.n > 1 ? " (" + c.n + ")" : "") })); });
  }

  function sizeEntry(entry) {
    if (!entry.chart || entry.view === "table") return;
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
    var head = ["interview_id", "version", "language", "enumerator", "started", "finished", "complete", "lat", "lng"];
    def.questions.forEach(function (q) { head.push(q.id); if (q.other) head.push(q.id + "_other"); });
    var lines = [head];
    ndx.allFiltered().forEach(function (d) {
      var r = d.r;
      var row = [r.uid, r.v, r.lang, r.e || "", r.started || "", r.finished || "", r.complete ? "yes" : "no", r.lat == null ? "" : r.lat, r.lng == null ? "" : r.lng];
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
