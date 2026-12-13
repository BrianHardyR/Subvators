// Studio: sign in, forced password change, and the signed-in app (Home, Forms, Insights, Team),
// with a search sheet. The form editor lives in editor.js.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var views = ["view-login", "view-reset", "view-home"];
  var me = null, forms = [], members = [], formsFilter = null, formsLoaded = false, homeLoaded = false;
  var watching = []; // screens kept in step with the server while signed in (studio/data.js)

  // Icons: fixed markup only, never built from user text.
  var ICONS = {
    home: '<path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
    forms: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    publish: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>',
    lang: '<path d="M4 5h9M8.5 3v2M6 5c0 4 3 7 6 8M11 5c0 4-3 8-7 9"/><path d="m13 21 4-9 4 9M14.5 18h5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    quote: '<path d="M5 6h14v10H9l-4 4z"/><path d="M9 10h6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    spark: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    stop: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5h5v5h-5z"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  };
  function icon(name) {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name] || "";
    return s;
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  // ---------- basics ----------
  function show(id) {
    $("loading").hidden = true;
    views.forEach(function (v) { $(v).hidden = v !== id; });
    $("top").hidden = id === "view-home";
    document.body.classList.toggle("in-app", id === "view-home");
    var first = id === "view-home" ? null : $(id).querySelector("input");
    if (first) first.focus();
  }

  // Reads come from the shared cache; changes are sent and then refresh whatever is on screen.
  function api(path, body, opts) { return body ? window.SVData.send(path, body, opts) : window.SVData.get(path, opts); }

  function fail(id, err) { $(id).textContent = err.message; $(id).hidden = false; }
  // A form's submit button shows a spinner and its data-busy label ("Signing in…") while it works.
  function busy(form, on) { var b = form.querySelector("button[type=submit]"); window.SVBusy.button(b, on, b.dataset.busy); }

  function ago(iso) {
    if (!iso) return "";
    var s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    if (s < 172800) return "yesterday";
    if (s < 30 * 86400) return Math.round(s / 86400) + " days ago";
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function statusOf(f) {
    if (f.status === "closed") return { text: "Closed", live: false };
    if (!f.published) return { text: "Draft", live: false };
    if (f.latest > f.published) return { text: "Live · draft v" + f.latest, live: true };
    return { text: "Live", live: true };
  }
  function formLink(f, code) { return location.origin + "/s/" + encodeURIComponent(f.id) + (code ? "?l=" + code : ""); }
  var MODE_NAMES = { interviewer: "Interviewer-led", self: "Self-completed", both: "Respondents and enumerators" };

  // ---------- sign in ----------
  function route(user) {
    me = user;
    if (!user) { showSetupProblems(); return show("view-login"); }
    if (user.mustReset) return showReset(false);
    $("hello").textContent = "Hello, " + user.name.split(" ")[0];
    var initials = user.name.split(/\s+/).map(function (w) { return w[0] || ""; }).join("").slice(0, 2).toUpperCase();
    $("avatar").textContent = initials || "?";
    $("you").textContent = user.name + (user.email === "breakglass" ? " · setup account" : " · " + user.email) + (user.role === "admin" ? " · admin" : "");
    show("view-home");
    $("team-panel").hidden = user.role !== "admin";
    $("data-panel").hidden = user.role !== "admin";
    $("privacy-panel").hidden = user.role !== "admin";
    stopWatching();
    var homeReady = new Promise(function (done) {
      watching.push(window.SVData.watch("/api/forms", function (d) { showForms(d); }, formsState));
      watching.push(window.SVData.watch("/api/home?tz=" + new Date().getTimezoneOffset(), function (d) { showHome(d); done(); }, homeState));
    });
    if (user.role === "admin") {
      watching.push(window.SVData.watch("/api/team", showTeam, teamState));
      watching.push(window.SVData.watch("/api/team/backup", showData, dataState));
      loadPrivacy();
    }
    watching.push(window.SVData.watch("/api/enumerators", showField));
    checkConnections();
    homeReady.then(function () { homeGuide(); });
    // Insights' Search button links to /studio#search: open Home with the search sheet on top.
    if (location.hash === "#search") { history.replaceState(null, "", location.pathname + location.search + "#home"); openTab("#home"); openSearch(""); }
    else openTab(location.hash);
  }

  // ---------- first-time guides (studio/guide.js) ----------
  function homeGuide(force) {
    if (!window.SVGuide || $("view-home").hidden || $("pane-home").hidden) return;
    var setup = me && me.email === "breakglass";
    var steps = [
      { title: "Welcome to Studio", text: "This is where the team makes survey forms, sends them out and sees the results. This short tour shows you around; it takes under a minute." },
      { target: "#open-search", title: "Search everything", text: "Find a form, a question, a team member, or what people wrote in their answers. It understands meaning, so searching “radio reception” also finds “signal problems”." },
      { target: ".a-recent", title: "Your campaigns", text: "The forms worked on most recently. Tap one to see how many answers came in, share its link or give enumerators their codes." },
      { target: ".a-tiles", title: "Make and run", text: "Start a form from scratch, let AI draft one from your notes or a PDF, look after enumerators, or open the results." },
      { target: '.tabbar a[data-tab="forms"]', title: "Forms", text: "Every form in one list, with its status: draft, live or closed." },
      { target: '.tabbar a[data-tab="insights"]', title: "Insights", text: "Charts for each form. Tap any chart to filter all the others, for example to see only women in Kakuma." },
      setup
        ? { target: '.tabbar a[data-tab="team"]', title: "Add your team first", text: "You're using the setup account. Open Team to add each person with their own email; they get a temporary password and choose their own when they first sign in." }
        : { target: '.tabbar a[data-tab="team"]', title: "Team and settings", text: "Your account and password. Admins add and manage the team here. You can replay these guides from here too." },
    ];
    window.SVGuide.run("home", steps, { force: force, label: "Studio tour", doneLabel: "Start using Studio" });
  }
  function formGuide(f) {
    if (!window.SVGuide) return;
    window.SVGuide.run("form-page", [
      { target: ".fhead", title: "This form's page", text: "Its status and how many answers have come in. Everything to do with this one form starts here." },
      { target: "#form-detail .actions", title: "What you can do", text: "Edit the questions, try the form on your own phone (answers you give while trying it are kept apart from real results), publish it, share the link and open its Insights." },
      { target: "#form-detail .enumerators", title: "Enumerators", text: "Give each interviewer a code. They type it once on their phone, and can then work offline. You can withdraw a code at any time." },
    ], { label: "Form page guide" });
  }

  function stopWatching() { watching.forEach(function (w) { w.stop(); }); watching = []; }

  async function showSetupProblems() {
    try {
      var h = await window.SVData.get("/api/health", { anyStatus: true, fresh: true });
      if (h.problems && h.problems.length) { $("login-error").textContent = "Studio isn't fully set up yet, so signing in may not work. Ask whoever manages the website to check its settings (details are on the Team tab once someone can sign in)."; $("login-error").hidden = false; }
    } catch (e) { /* offline */ }
  }

  async function start() {
    try { route(await api("/api/auth/me", null, { fresh: true, retry: false })); }
    catch (e) { route(null); }
  }

  $("form-login").addEventListener("submit", async function (e) {
    e.preventDefault(); $("login-error").hidden = true; busy(this, true);
    try { route(await api("/api/auth/login", { email: $("login-email").value, password: $("login-password").value })); $("form-login").reset(); }
    catch (err) { fail("login-error", err); }
    busy(this, false);
  });

  // The same screen serves the forced change after a temporary password and a voluntary change.
  function showReset(voluntary) {
    $("reset-lead").textContent = voluntary
      ? "Use at least 12 characters; a short sentence works well."
      : "You signed in with a temporary password. Choose your own before continuing. Use at least 12 characters; a short sentence works well.";
    $("reset-current-label").textContent = voluntary ? "Current password" : "Temporary password";
    $("reset-cancel").hidden = !voluntary;
    show("view-reset");
  }
  $("reset-cancel").addEventListener("click", function () { $("form-reset").reset(); $("reset-error").hidden = true; show("view-home"); });
  $("change-password").addEventListener("click", function () { showReset(true); });
  $("replay-guides").addEventListener("click", function () { window.SVGuide.resetAll(); go("#home"); setTimeout(function () { homeGuide(true); }, 300); });

  $("form-reset").addEventListener("submit", async function (e) {
    e.preventDefault(); $("reset-error").hidden = true;
    if ($("reset-next").value !== $("reset-again").value) return fail("reset-error", new Error("The two new passwords don't match."));
    busy(this, true);
    try { route(await api("/api/auth/password", { current: $("reset-current").value, next: $("reset-next").value })); $("form-reset").reset(); }
    catch (err) { fail("reset-error", err); }
    busy(this, false);
  });

  $("signout").addEventListener("click", async function () {
    var btn = this; window.SVBusy.button(btn, true, "Signing out…");
    try { await api("/api/auth/logout", {}); } catch (e) { /* signed out anyway */ }
    window.SVBusy.button(btn, false);
    $("temp-panel").hidden = true; $("code-panel").hidden = true; closeSearch(); if (window.SVGuide) window.SVGuide.stop();
    window.SVEditor.forgetAll(); window.SVEditor.reset(); editorHash = null; stopWatching(); window.SVData.clear(); members = []; forms = []; formsLoaded = homeLoaded = false; route(null);
  });

  function leaveEditor() {
    return window.SVEditor.leaveDialog();
  }

  // ---------- tabs ----------
  function openTab(hash) {
    var h = String(hash || "").replace(/^#/, "");
    var m = /^form\/(.+)$/.exec(h), e = /^edit\/(.+)$/.exec(h);
    var pane = m ? "pane-form" : e || h === "new" ? "pane-editor" : ({ forms: "pane-forms", insights: "pane-insights", team: "pane-team" })[h] || "pane-home";
    // Leaving the editor with unsaved changes: ask first, and stay if they say no.
    if (editorHash && editorHash !== "#" + h) {
      if (window.SVEditor.dirty()) {
        var target = "#" + h;
        stayHash = editorHash; location.hash = editorHash;
        leaveEditor().then(function (yes) { if (yes) { window.SVEditor.reset(); editorHash = null; location.hash = target; } });
        return;
      }
      window.SVEditor.reset(); editorHash = null;
    }
    if (h !== "forms") formsFilter = null;
    if (window.SVGuide) window.SVGuide.stop();
    document.querySelectorAll("#view-home .pane").forEach(function (p) { p.hidden = p.id !== pane; });
    var tab = $(pane).dataset.tab;
    document.querySelectorAll(".tabbar a").forEach(function (a) {
      if (a.dataset.tab === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.body.classList.toggle("in-editor", pane === "pane-editor");
    setBack(pane === "pane-form" ? "Forms" : pane === "pane-editor" ? (e ? "Form" : "Forms") : null);
    if (pane === "pane-editor") {
      if (editorHash === "#" + h) return;
      editorHash = "#" + h;
      if (e) window.SVEditor.open(decodeURIComponent(e[1])); else window.SVEditor.create();
    }
    if (pane === "pane-form") renderFormDetail(decodeURIComponent(m[1]));
    if (pane === "pane-forms") renderForms();
    window.scrollTo(0, 0);
  }
  // A thin line under the app bar once the page has scrolled.
  window.addEventListener("scroll", function () { document.body.classList.toggle("scrolled", window.scrollY > 4); }, { passive: true });
  var editorHash = null, stayHash = null;
  // The app bar: the brand on the four tabs, "‹ Forms" / "‹ Form" on the pages below them.
  function setBack(label) {
    $("appbrand").hidden = Boolean(label); $("appback").hidden = !label;
    if (label) { $("appback-label").textContent = label; $("appback").setAttribute("aria-label", "Back to " + label.toLowerCase()); }
  }
  $("appback").addEventListener("click", function () {
    if (!$("pane-editor").hidden) window.SVEditor.back(); // asks first if there are unsaved changes
    else go("#forms");
  });
  window.addEventListener("hashchange", function () {
    if (stayHash && location.hash === stayHash) { stayHash = null; return; }
    if (!$("view-home").hidden) openTab(location.hash);
  });
  function go(hash) { if (location.hash === hash) openTab(hash); else location.hash = hash; }
  $("avatar").addEventListener("click", function () { go("#team"); });

  // Fetch again whatever is on screen (changes sent with api() already do this).
  function refresh() { return window.SVData.invalidate(); }

  // ---------- home ----------
  function homeState(s) {
    if (s.loading && !homeLoaded) window.SVBusy.skeleton($("recents"), "recents", 3, "Loading your campaigns…");
    if (s.error && !homeLoaded) { window.SVBusy.done($("recents")); $("recents").textContent = ""; }
  }
  function showHome(data) {
    homeLoaded = true; window.SVBusy.done($("recents"));
    renderRecents(data.recent);
    renderProgress(data.inProgress);
    renderAttention(data.attention);
  }

  function renderRecents(list) {
    var box = $("recents"); box.textContent = "";
    if (!list.length) {
      var empty = el("div", "recent empty"); empty.setAttribute("role", "listitem");
      empty.append(el("strong", null, "No forms yet"), el("span", null, "Start with New form below, or let AI draft one from a brief."));
      box.append(empty);
      return;
    }
    list.forEach(function (f, i) {
      var st = statusOf(f);
      var card = el("a", "recent" + (i === 0 ? " lead" : "")); card.href = "#form/" + encodeURIComponent(f.id); card.setAttribute("role", "listitem");
      var top = el("span", "recenttop");
      top.append(icon(f.mode === "self" ? "forms" : "team"), el("span", "badge" + (st.live ? " live" : ""), st.text));
      card.append(top, el("strong", null, f.title), el("span", "meta", plural(f.responses, "answer", "answers") + " · " + ago(f.updated)));
      box.append(card);
    });
  }

  function renderProgress(list) {
    $("progress-sect").hidden = !list.length;
    var box = $("progress"); box.textContent = "";
    list.forEach(function (f) {
      var card = el("article", "pcard"); card.setAttribute("role", "listitem");
      var head = el("div", "phead");
      head.append(el("span", "livedot", "Live"), el("h3", null, f.title));
      var nums = el("div", "pnums");
      var big = el("span", "big", String(f.today));
      nums.append(big, el("span", null, f.today === 1 ? "answer today" : "answers today"));
      var spark = el("div", "spark"); spark.setAttribute("role", "img");
      spark.setAttribute("aria-label", "Answers per day over the last 7 days: " + f.week.join(", "));
      var max = Math.max.apply(null, f.week.concat([1]));
      f.week.forEach(function (n, i) {
        var b = el("span", i === 6 ? "today" : ""); b.style.height = Math.max(4, Math.round(n / max * 100)) + "%"; spark.append(b);
      });
      nums.append(spark);
      card.append(head, nums);
      if (f.target) {
        var pct = Math.min(100, Math.round(f.responses / f.target * 100));
        var meter = el("div", "meter"); meter.setAttribute("role", "progressbar");
        meter.setAttribute("aria-valuemin", "0"); meter.setAttribute("aria-valuemax", String(f.target)); meter.setAttribute("aria-valuenow", String(f.responses));
        meter.setAttribute("aria-label", "Progress towards the sample target");
        var fill = el("span"); fill.style.width = pct + "%"; meter.append(fill);
        card.append(meter, el("p", "pmeta", f.responses + " of " + f.target + " towards the sample target" + (f.lastAnswer ? " · last answer " + ago(f.lastAnswer) : "")));
      } else {
        card.append(el("p", "pmeta", plural(f.responses, "answer", "answers") + " in total" + (f.lastAnswer ? " · last " + ago(f.lastAnswer) : "") + " · no target set yet"));
      }
      var acts = el("div", "pacts");
      var ins = el("a", "button small gold"); ins.href = "/insights/" + encodeURIComponent(f.id);
      ins.append(icon("chart"), document.createTextNode("Open Insights"));
      var share = el("button", "button small ghost"); share.type = "button";
      share.append(icon("share"), document.createTextNode("Share link"));
      share.addEventListener("click", function () { shareLink(f, share); });
      acts.append(ins, share);
      card.append(acts);
      box.append(card);
    });
  }

  // Share a form: your own link ("Shared by <you>", so the team sees who brought answers in) with a QR
  // code to show or print. Forms only enumerators fill in share the main link, for enumerators to open.
  async function shareLink(f, btn) {
    var url = formLink(f), note = "Enumerators open this link, then sign in with their code.", title = "Share “" + f.title + "”";
    if (f.mode !== "interviewer") {
      try {
        if (btn) window.SVBusy.button(btn, true, "Getting your link…");
        var r = await api("/api/forms/links", { form: f.id, mine: true });
        url = formLink(f, r.link.id);
        note = "Your own link: answers through it count as shared by you. Show the QR code for people to scan, or send the link. For a link without your name, use the main link under Links on the form's page.";
      } catch (e) { note = "Couldn't get your own link (" + e.message + "), so this is the main link."; }
      finally { if (btn) window.SVBusy.button(btn, false); }
    }
    return window.SVShare.open({ title: title, url: url, note: note, file: f.id, label: f.title, shareTitle: f.title });
  }

  var ATTENTION_ICON = { translation: "lang", quiet: "clock", publish: "publish", empty: "share", target: "flag", team: "key" };
  function renderAttention(list) {
    $("attention-sect").hidden = !list.length;
    var ul = $("attention"); ul.textContent = "";
    list.slice(0, 6).forEach(function (a) {
      var li = el("li");
      var link = el("a", "row-card"); link.href = a.form ? "#form/" + encodeURIComponent(a.form) : "#team";
      var ic = el("span", "ic" + (a.kind === "translation" || a.kind === "target" ? " gold" : a.kind === "quiet" ? " warn" : ""));
      ic.append(icon(ATTENTION_ICON[a.kind] || "flag"));
      var txt = el("span", "txt"); txt.append(el("strong", null, a.title), el("span", null, a.sub));
      link.append(ic, txt, icon("chevron"));
      li.append(link); ul.append(li);
    });
    if (list.length > 6) ul.append(el("li", "hint", "And " + (list.length - 6) + " more."));
  }

  $("tile-new").addEventListener("click", function () { openEditor(null); });
  $("tile-ai").addEventListener("click", function () { openEditor(null); });
  $("tile-enum").addEventListener("click", function () { formsFilter = "interviewer"; location.hash === "#forms" ? renderForms() : (location.hash = "#forms"); setTimeout(function () { formsFilter = "interviewer"; renderForms(); }, 0); });
  $("tile-insights").addEventListener("click", function () { go("#insights"); });

  // ---------- forms ----------
  function formsState(s) {
    if (s.loading && !formsLoaded) { window.SVBusy.skeleton($("forms"), "cards", 3, "Loading forms…"); window.SVBusy.skeleton($("insights-list"), "cards", 3, "Loading forms…"); }
    if (s.error) { window.SVBusy.done($("forms")); window.SVBusy.done($("insights-list")); fail("forms-error", s.error); }
  }
  // The form list changed (first load, or after any change): redraw the list and an open form's page.
  function showForms(data) {
    $("forms-error").hidden = true;
    forms = data.forms; formsLoaded = true;
    window.SVBusy.done($("forms")); window.SVBusy.done($("insights-list"));
    $("load-sample").hidden = forms.some(function (f) { return f.id === "ref-fmkk-sample"; });
    renderForms();
    renderInsightsList();
    if (!$("pane-form").hidden) { var m = /^#form\/(.+)$/.exec(location.hash); if (m) renderFormDetail(decodeURIComponent(m[1])); }
  }

  function renderForms() {
    var list = $("forms"); list.textContent = "";
    var shown = formsFilter ? forms.filter(function (f) { return f.mode === formsFilter || (formsFilter === "interviewer" && f.mode === "both"); }) : forms;
    $("forms-filter-note").hidden = !formsFilter;
    $("forms-filter-note").textContent = "Showing forms filled in by enumerators. Open one to issue or withdraw enumerator codes.";
    if (!shown.length) list.append(el("li", "hint", formsFilter ? "No forms filled in by enumerators yet." : "No forms yet."));
    shown.forEach(function (f) {
      var st = statusOf(f);
      var li = el("li");
      var a = el("a", "row-card"); a.href = "#form/" + encodeURIComponent(f.id);
      var ic = el("span", "ic" + (st.live ? " forest" : "")); ic.append(icon(f.mode === "self" ? "forms" : "team"));
      var txt = el("span", "txt");
      txt.append(el("strong", null, f.title), el("span", null, st.text + " · " + plural(f.responses, "answer", "answers") + (f.updated ? " · " + ago(f.updated) : "")));
      a.append(ic, txt, icon("chevron"));
      li.append(a); list.append(li);
    });
  }

  function action(name, label, fn, opts) {
    opts = opts || {};
    var b = el(opts.href ? "a" : "button", "act" + (opts.danger ? " danger" : "") + (opts.primary ? " primary" : ""));
    if (opts.href) { b.href = opts.href; if (opts.newTab) { b.target = "_blank"; b.rel = "noopener"; } }
    else {
      b.type = "button";
      // A job that returns a promise shows a spinner and opts.busy ("Publishing…") until it ends.
      b.addEventListener("click", function (e) {
        if (b.classList.contains("is-busy")) return;
        var go = function (answer) {
          var r = fn.call(b, e, answer);
          if (r && r.then) window.SVBusy.run(b, opts.busy || "Working…", r);
        };
        // opts.ask: a modal asked first; the job runs only if it returns something truthy.
        if (opts.ask) Promise.resolve(opts.ask()).then(function (answer) { if (answer) go(answer); });
        else go();
      });
    }
    b.append(el("span", "ic"), el("span", null, label));
    b.firstChild.append(icon(name));
    return b;
  }

  var checkedFor = null;
  function renderFormDetail(id) {
    var box = $("form-detail"); box.textContent = "";
    var f = forms.find(function (x) { return x.id === id; });
    if (!f) {
      // Not in the list we have: it may be new (made by someone else, or a moment ago), so ask the server once.
      if (formsLoaded && checkedFor !== id) { checkedFor = id; window.SVBusy.skeleton(box, "detail", 1, "Loading the form…");
        refresh().then(function () { if (!$("pane-form").hidden && location.hash === "#form/" + encodeURIComponent(id)) renderFormDetail(id); });
        return;
      }
      if (formsLoaded) box.append(el("p", "hint", "This form wasn't found. It may have been deleted.")); else window.SVBusy.skeleton(box, "detail", 1, "Loading the form…");
      return;
    }
    window.SVBusy.done(box);
    var st = statusOf(f);
    var head = el("div", "fhead");
    head.append(el("span", "badge" + (st.live ? " live" : ""), st.text), el("h1", null, f.title),
      el("p", "hint", MODE_NAMES[f.mode] + " · " + plural(f.responses, "answer", "answers") + " (" + f.complete + " complete)" + (f.updated ? " · updated " + ago(f.updated) : "")));
    box.append(head);
    var err = el("p", "error"); err.hidden = true; err.setAttribute("role", "alert");
    function oops(e) { err.textContent = e.message; err.hidden = false; err.scrollIntoView({ block: "center" }); }

    var live = Boolean(f.published) && f.status !== "closed";
    var grid = el("div", "actions");
    grid.append(action("edit", "Edit", function () { openEditor(f.id); }));
    grid.append(action("phone", "Test on this phone", null, { href: "/s/" + encodeURIComponent(f.id) + "?preview=" + f.latest, newTab: true }));
    if (live) grid.append(action("open", "Open live form", null, { href: "/s/" + encodeURIComponent(f.id), newTab: true }));
    if (live) grid.append(action("share", "Share link", function () { shareLink(f, this); }));
    grid.append(action("chart", "Insights", null, { href: "/insights/" + encodeURIComponent(f.id) }));
    grid.append(action("flask", "Add 300 made-up test answers", async function () {
      try { var r = await api("/api/forms/sample-answers", { id: f.id, count: 300 }); location.href = "/insights/" + encodeURIComponent(f.id) + "?test=1&version=" + r.version; await new Promise(function () {}); }
      catch (e) { oops(e); }
    }, { busy: "Adding 300 answers…" }));
    box.append(grid, err, publishingPanel(f, live, oops));

    if (f.mode !== "interviewer" && f.published) {
      var lsect = el("section", "panel links");
      lsect.append(el("h2", null, "Links"), el("p", "hint", "Make a link for each place you share the form, to see where answers come from. Opens count each phone once, and no one is identified."));
      var lwait = el("div"); lsect.append(lwait); window.SVBusy.skeleton(lwait, "rows", 2, "Loading links…");
      box.append(lsect);
      loadLinks(f, lsect, live, oops);
    }
    if (f.mode !== "self" && live) {
      var sect = el("section", "panel enumerators");
      sect.append(el("h2", null, "Enumerators"));
      var wait = el("div"); sect.append(wait); window.SVBusy.skeleton(wait, "rows", 2, "Loading enumerators…");
      box.append(sect);
      loadEnumerators(f, sect, oops);
    }
    setTimeout(function () { if (!$("pane-form").hidden) formGuide(f); }, 0);
  }

  // ---------- publishing: putting a form up, when it closes, taking it down, deleting it ----------
  function when(iso) { return new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
  function localInput(iso) { // ISO time -> the value a datetime-local box shows, in this device's time
    var d = new Date(iso), pad = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function publishingPanel(f, live, oops) {
    var sect = el("section", "panel publishing");
    sect.append(el("h2", null, "Publishing"));
    var closed = f.status === "closed";
    sect.append(el("p", "pubstate", closed
      ? "Closed" + (f.closedAt ? " since " + when(f.closedAt) : "") + ". The link says the survey has closed and enumerator codes no longer sign in. Interviews started on phones before then are still accepted when they arrive."
      : live ? "Live: version " + f.published + " is taking answers" + (f.closesAt ? " until " + when(f.closesAt) + ", then it closes by itself." : ".")
      : "Not published yet. Nobody can open it until you publish it."));

    var acts = el("div", "actions");
    if (f.published !== f.latest) acts.append(action("publish", "Publish version " + f.latest, function () { return publish(f, false, oops); }, { primary: true, busy: "Publishing…" }));
    if (f.published && f.latest > f.published) acts.append(action("undo", "Discard draft version " + f.latest, async function () {
      try { await api("/api/forms/delete", { id: f.id, version: f.latest }); } catch (e) { oops(e); }
    }, { danger: true, busy: "Discarding…", ask: function () {
      return window.SVDialog.confirm({ title: "Discard draft version " + f.latest + "?", body: "The changes in this draft of “" + f.title + "” are thrown away. The live version " + f.published + " stays as it is.", ok: "Discard draft", danger: true });
    } }));
    if (live) acts.append(action("stop", "Close it now", async function () {
      try { await api("/api/forms/close", { id: f.id }); } catch (e) { oops(e); }
    }, { busy: "Closing…", ask: function () {
      return window.SVDialog.confirm({ title: "Close “" + f.title + "” now?", list: ["People with the link see that the survey has closed.", "Enumerator codes stop signing in.", "Interviews already started on phones are still accepted when they arrive."], note: "You can reopen it at any time.", ok: "Close the survey" });
    } }));
    if (closed) acts.append(action("undo", "Reopen it", async function () {
      try { await api("/api/forms/close", { id: f.id, open: true }); } catch (e) { oops(e); }
    }, { busy: "Reopening…" }));
    if (acts.childNodes.length) sect.append(acts);

    // Closing on a date: the form counts as closed from then on, even if nobody is around to close it.
    if (!closed) {
      var form = el("form", "inline closeat"); form.noValidate = true;
      var label = el("label", null, f.closesAt ? "Closes automatically on" : "Close automatically on a date"); label.htmlFor = "closes-" + f.id;
      var input = el("input"); input.id = "closes-" + f.id; input.type = "datetime-local"; input.min = localInput(new Date(Date.now() + 60000).toISOString());
      if (f.closesAt) input.value = localInput(f.closesAt);
      var save = el("button", "button", f.closesAt ? "Change" : "Set closing date"); save.type = "submit"; save.dataset.busy = "Saving…";
      // iPhones show an empty date box as a blank strip, so a hint sits inside it until a date is picked.
      var box = el("span", "dtbox"); box.dataset.placeholder = "Choose a date and time";
      var empty = function () { box.classList.toggle("empty", !input.value); };
      input.addEventListener("input", empty); input.addEventListener("change", empty); empty();
      box.append(input);
      form.append(label, box, save);
      form.addEventListener("submit", async function (ev) {
        ev.preventDefault();
        if (!input.value) { oops(new Error("Choose the date and time it should close.")); return; }
        window.SVBusy.button(save, true, "Saving…");
        try { await api("/api/forms/close", { id: f.id, closesAt: new Date(input.value).toISOString() }); }
        catch (e) { oops(e); window.SVBusy.button(save, false); }
      });
      sect.append(form);
      if (f.closesAt) {
        var clear = el("button", "link", "Remove the closing date"); clear.type = "button";
        clear.addEventListener("click", function () { window.SVBusy.run(clear, "Removing…", api("/api/forms/close", { id: f.id, closesAt: null }).catch(oops)); });
        sect.append(clear);
      }
      sect.append(el("p", "hint", "Times are in this device's time zone." + (f.published ? "" : " The date applies once the form is published.")));
    }

    // Deleting: forms without real answers go straight away; with real answers, an admin deletes a closed form.
    var del = el("div", "deletezone");
    if (!f.responses) del.append(action("trash", "Delete form", async function () {
      try { await api("/api/forms/delete", { id: f.id }); location.hash = "#forms"; } catch (e) { oops(e); }
    }, { danger: true, busy: "Deleting…", ask: function () {
      return window.SVDialog.confirm({ title: "Delete “" + f.title + "”?", body: "Its versions, enumerator codes and test answers are removed. This can't be undone.", ok: "Delete form", danger: true });
    } }));
    else if (closed && me && me.role === "admin") del.append(action("trash", "Delete form and its " + plural(f.responses, "answer", "answers"), async function (e, typed) {
      try { await api("/api/forms/delete", { id: f.id, confirm: typed[0] }); location.hash = "#forms"; } catch (err) { oops(err); }
    }, { danger: true, busy: "Deleting…", ask: function () {
      return window.SVDialog.prompt({
        title: "Delete “" + f.title + "” and its answers?",
        body: "This permanently deletes the form, its " + plural(f.responses, "real answer", "real answers") + ", enumerator codes, and anything worked out from them (search, AI summaries). It can't be undone.\n\nIf the answers might be needed, download a backup first (Team → Your data).",
        fields: [{ label: "Type the form's link name to confirm: " + f.id, placeholder: f.id }],
        match: f.id, ok: "Delete for good", danger: true,
      });
    } }));
    else del.append(el("p", "hint", closed ? "Only an admin can delete a form that has answers." : "To delete this form and its answers, close it first. Only an admin can delete a form with answers."));
    sect.append(del);
    return sect;
  }

  async function publish(f, override, oops) {
    try {
      await api("/api/forms/publish", { id: f.id, version: f.latest, override: override });
    } catch (err) {
      if (err.status === 409 && !override) {
        var yes = await window.SVDialog.confirm({ title: "Publish with these warnings?", body: err.message, list: err.warnings || [], ok: "Publish anyway" });
        if (yes) return publish(f, true, oops);
        return;
      }
      oops(err);
    }
  }

  // Tracked links: one per place the form is shared, each with how many phones opened it and how many
  // answers came through it. Enumerators' interviews are counted under their codes instead.
  async function loadLinks(f, box, live, oops) {
    var data;
    try { data = await api("/api/forms/links?form=" + encodeURIComponent(f.id)); } catch (err) { while (box.childNodes.length > 2) box.lastChild.remove(); return oops(err); }
    while (box.childNodes.length > 2) box.lastChild.remove(); // the placeholder
    function reload() { while (box.childNodes.length > 2) box.lastChild.remove(); loadLinks(f, box, live, oops); }
    function nums(x) {
      var rate = x.opens ? Math.round((100 * x.answers) / x.opens) + "%" : null;
      var p = el("p", "lnums");
      p.append(el("b", null, String(x.opens)), document.createTextNode(" opened · "), el("b", null, String(x.answers)), document.createTextNode(" " + (x.answers === 1 ? "answer" : "answers") + (rate && x.answers <= x.opens ? " · " + rate : "")));
      return p;
    }
    function copyBtn(url, name) {
      var b = el("button", "button small outline", "Copy"); b.type = "button";
      b.setAttribute("aria-label", "Copy the link for " + name);
      b.addEventListener("click", async function () {
        try { await navigator.clipboard.writeText(url); b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 2000); }
        catch (e) { window.SVDialog.prompt({ title: "Copy the link", body: "Copy this link and share it in " + name + ".", fields: [{ label: "Link", value: url }], ok: "Done", cancel: null }); }
      });
      return b;
    }
    var ul = el("ul", "plain linklist");
    function row(name, url, x, link) {
      var li = el("li" , link && !link.active ? "stopped" : null);
      var top = el("div", "ltop");
      var who = el("div", "lwho");
      who.append(el("strong", null, name + (link && !link.active ? " (stopped)" : "")), el("span", "lurl", url.replace(/^https?:\/\//, "")));
      var qr = el("button", "button small outline", "QR"); qr.type = "button";
      qr.setAttribute("aria-label", "QR code for " + name);
      qr.addEventListener("click", function () { window.SVShare.open({ title: name, url: url, note: link && link.personal ? "A personal link: answers through it count as " + name.toLowerCase() + "." : "Print it on posters or show it on a screen; answers through it count under “" + name + "”.", file: f.id + (link ? "-" + link.id : ""), label: f.title + (link ? " · " + name : ""), shareTitle: f.title }); });
      var tools = el("div", "ltools"); tools.append(qr, copyBtn(url, name));
      top.append(who, tools);
      li.append(top, nums(x));
      if (link) {
        var acts = el("div", "lacts");
        var ren = el("button", "link", "Rename"); ren.type = "button";
        ren.addEventListener("click", async function () {
          var v = await window.SVDialog.prompt({ title: "Rename the link", fields: [{ label: "Where it's shared", value: link.name }], ok: "Rename" });
          if (v == null) return;
          var name2 = Array.isArray(v) ? v[0] : v;
          try { await api("/api/forms/links", { form: f.id, id: link.id, name: name2 }); reload(); } catch (e) { oops(e); }
        });
        var stop = el("button", "link", link.active ? "Stop" : "Restart"); stop.type = "button";
        stop.addEventListener("click", async function () {
          if (link.active && !(await window.SVDialog.confirm({ title: "Stop “" + link.name + "”?", body: "The link still opens the form, but new answers from it count under the main link. You can restart it later.", ok: "Stop link" }))) return;
          window.SVBusy.run(stop, link.active ? "Stopping…" : "Restarting…", api("/api/forms/links", { form: f.id, id: link.id, active: !link.active }).then(reload, oops));
        });
        acts.append(ren, stop);
        li.append(acts);
      }
      ul.append(li);
    }
    row("Main link", formLink(f), data.main, null);
    data.links.forEach(function (l) { row(l.name, formLink(f, l.id), l, l); });
    box.append(ul);
    if (!live) return;
    var form = el("form", "inline"); form.noValidate = true;
    var label = el("label", null, "Where you'll share it"); label.htmlFor = "link-" + f.id;
    var input = el("input"); input.id = "link-" + f.id; input.type = "text"; input.autocomplete = "off"; input.maxLength = 80; input.placeholder = "e.g. WhatsApp: Bidibidi leaders";
    var goBtn = el("button", "button", "Make link"); goBtn.type = "submit";
    form.append(label, input, goBtn);
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (goBtn.classList.contains("is-busy")) return;
      window.SVBusy.button(goBtn, true, "Making…");
      try { await api("/api/forms/links", { form: f.id, name: input.value }); reload(); }
      catch (err) { oops(err); window.SVBusy.button(goBtn, false); }
    });
    box.append(form);
  }

  // An enumerator's code, shown once. It works on every form they're assigned to.
  function showCode(name, code, where) {
    $("code-for").textContent = "For " + name + (where ? " (" + where + ")" : "") + ":";
    $("code-value").textContent = code;
    $("code-panel").hidden = false; $("code-panel").scrollIntoView({ block: "center" });
  }

  // The form's enumerators: people from the team list assigned to it (one code each, for all their
  // forms), and any older form-only codes. Assign someone already on the list, or add someone new.
  async function loadEnumerators(f, box, oops) {
    var data;
    try { data = await api("/api/forms/enumerators?form=" + encodeURIComponent(f.id)); } catch (err) { while (box.childNodes.length > 1) box.lastChild.remove(); return oops(err); }
    while (box.childNodes.length > 1) box.lastChild.remove(); // the placeholder
    function reload() { while (box.childNodes.length > 1) box.lastChild.remove(); loadEnumerators(f, box, oops); }
    box.append(el("p", "hint", "Each enumerator has one code for all their forms. Manage everyone on the Team tab."));
    var ul = el("ul", "plain");
    if (!data.enumerators.length) ul.append(el("li", "hint", "No one assigned yet."));
    data.enumerators.forEach(function (e) {
      var row = el("li");
      var state = !e.personActive ? " · withdrawn from all forms" : e.active ? "" : " · not on this form";
      row.append(el("span", null, e.name + " · " + e.responses + " sent" + state + (e.person ? "" : " · form-only code")));
      if (e.personActive) {
        var b = el("button", "link", e.active ? "Remove from this form" : "Assign again"); b.type = "button";
        b.addEventListener("click", function () {
          window.SVBusy.run(b, e.active ? "Removing…" : "Assigning…", api("/api/forms/enumerators", { form: f.id, id: e.id, active: !e.active }).then(reload, oops));
        });
        row.append(b);
      }
      ul.append(row);
    });
    box.append(ul);
    if (data.others.length) {
      var pick = el("form", "inline"); pick.noValidate = true;
      var plabel = el("label", null, "Assign someone from the team list"); plabel.htmlFor = "assign-" + f.id;
      var sel = el("select"); sel.id = "assign-" + f.id;
      data.others.forEach(function (p) { var o = el("option", null, p.name); o.value = p.id; sel.append(o); });
      var pbtn = el("button", "button", "Assign"); pbtn.type = "submit";
      pick.append(plabel, sel, pbtn);
      pick.addEventListener("submit", function (ev) {
        ev.preventDefault();
        window.SVBusy.run(pbtn, "Assigning…", api("/api/forms/enumerators", { form: f.id, person: sel.value }).then(reload, oops));
      });
      box.append(pick);
    }
    var form = el("form", "inline"); form.noValidate = true;
    var label = el("label", null, "Or add someone new"); label.htmlFor = "enum-" + f.id;
    var input = el("input"); input.id = "enum-" + f.id; input.type = "text"; input.autocomplete = "off"; input.placeholder = "Their name";
    var goBtn = el("button", "button outline", "Add and create code"); goBtn.type = "submit";
    form.append(label, input, goBtn);
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (goBtn.classList.contains("is-busy")) return;
      window.SVBusy.button(goBtn, true, "Adding…");
      try { var r = await api("/api/forms/enumerators", { form: f.id, name: input.value }); showCode(r.name, r.code, "form link: " + formLink(f)); reload(); }
      catch (err) { oops(err); window.SVBusy.button(goBtn, false); }
    });
    box.append(form);
  }

  // ---------- the field team (Team tab): enumerators as people, each assigned to any number of forms ----------
  var field = null, fieldOpen = {};
  function showField(d) {
    field = d;
    var ul = $("field-list"); ul.textContent = "";
    if (!d.people.length) ul.append(el("li", "hint", "No enumerators yet. Add someone below, then choose their forms."));
    d.people.forEach(function (p) {
      var li = el("li", p.active ? null : "off");
      var who = el("div", "who");
      var on = p.forms.filter(function (x) { return x.active; });
      who.append(el("strong", null, p.name + (p.active ? "" : " (withdrawn)")),
        el("span", null, (on.length ? on.map(function (x) { return x.title; }).join(", ") : "No forms yet") + " · " + plural(p.responses, "answer", "answers") + (p.last ? " · last sent " + ago(p.last) : "")));
      var det = el("details", "fieldforms"); det.open = Boolean(fieldOpen[p.id]); det.dataset.id = p.id;
      det.addEventListener("toggle", function () { fieldOpen[p.id] = det.open; });
      det.append(el("summary", null, "Forms and code"));
      var boxes = el("fieldset");
      boxes.append(el("legend", null, "Assigned to"));
      if (!d.forms.length) boxes.append(el("p", "hint", "No forms are filled in by enumerators yet."));
      d.forms.forEach(function (fm) {
        var lab = el("label", "check"); var cb = el("input"); cb.type = "checkbox";
        cb.checked = p.forms.some(function (x) { return x.id === fm.id && x.active; }); cb.disabled = !p.active;
        cb.addEventListener("change", function () {
          var body = { id: p.id }; body[cb.checked ? "assign" : "unassign"] = fm.id;
          cb.disabled = true;
          api("/api/enumerators", body).catch(function (e) { cb.checked = !cb.checked; fieldFail(e); }).then(function () { cb.disabled = false; });
        });
        var txt = el("span", "ft"); txt.append(el("span", null, fm.title + (fm.status === "published" ? "" : fm.status === "closed" ? " (closed)" : " (draft)")), el("small", null, "/s/" + fm.id));
        lab.append(cb, txt);
        boxes.append(lab);
      });
      var acts = el("div", "acts");
      var code = el("button", "link", "New code"); code.type = "button";
      code.addEventListener("click", async function () {
        if (!(await window.SVDialog.confirm({ title: "Give " + p.name + " a new code?", body: "Their current code stops working on every form. Phones already signed in keep working.", ok: "New code" }))) return;
        try { var r = await api("/api/enumerators", { id: p.id, newCode: true }); showCode(r.name, r.code); } catch (e) { fieldFail(e); }
      });
      var ren = el("button", "link", "Rename"); ren.type = "button";
      ren.addEventListener("click", async function () {
        var v = await window.SVDialog.prompt({ title: "Rename " + p.name, fields: [{ label: "Name", value: p.name }], ok: "Rename" });
        if (v) api("/api/enumerators", { id: p.id, name: v[0] }).catch(fieldFail);
      });
      var off = el("button", "link", p.active ? "Withdraw" : "Restore"); off.type = "button";
      off.addEventListener("click", async function () {
        if (p.active && !(await window.SVDialog.confirm({ title: "Withdraw " + p.name + "?", body: "Their code stops working on every form, and their phones can't send new interviews. Answers already sent are kept. You can restore them later.", ok: "Withdraw", danger: true }))) return;
        window.SVBusy.run(off, p.active ? "Withdrawing…" : "Restoring…", api("/api/enumerators", { id: p.id, active: !p.active }).catch(fieldFail));
      });
      acts.append(code, ren, off);
      det.append(boxes, acts);
      li.append(who, det);
      ul.append(li);
    });
    var older = $("field-older"); older.textContent = ""; older.hidden = !d.older.length;
    if (d.older.length) {
      older.append(el("h3", null, "Older form-only codes"), el("p", "hint", "Codes made before the team list, one per form. Move someone onto the list to give them one code for all their forms; their older codes of the same name move with them and stop working."));
      var oul = el("ul", "plain");
      d.older.forEach(function (o) {
        var li = el("li"); li.append(el("span", null, o.name + " · " + o.title + " · " + plural(o.responses, "answer", "answers") + (o.active ? "" : " · withdrawn")));
        var mv = el("button", "link", "Move to the team list"); mv.type = "button";
        mv.addEventListener("click", async function () {
          try { var r = await api("/api/enumerators", { adopt: o.id }); showCode(r.person.name, r.code, plural(r.forms, "form", "forms")); } catch (e) { fieldFail(e); }
        });
        li.append(mv); oul.append(li);
      });
      older.append(oul);
    }
  }
  function fieldFail(e) { $("field-error").textContent = e.message; $("field-error").hidden = false; }
  $("field-add").addEventListener("submit", async function (ev) {
    ev.preventDefault(); $("field-error").hidden = true;
    var btn = this.querySelector("button");
    if (btn.classList.contains("is-busy")) return;
    window.SVBusy.button(btn, true, "Adding…");
    try {
      var r = await api("/api/enumerators", { name: $("field-name").value });
      fieldOpen[r.person.id] = true; $("field-name").value = "";
      var open = document.querySelector('#field-list details[data-id="' + r.person.id + '"]'); if (open) open.open = true;
      showCode(r.person.name, r.code, "choose their forms under their name");
    } catch (err) { fieldFail(err); }
    window.SVBusy.button(btn, false);
  });

  function openEditor(id) { go(id ? "#edit/" + encodeURIComponent(id) : "#new"); }
  window.SVEditor.init($("pane-editor"), {
    // After leaving the editor, land on the form's page (or the list for a form never saved).
    close: function (id) { editorHash = null; refresh(); go(id ? "#form/" + encodeURIComponent(id) : "#forms"); },
    // A new form's first save gives it an address, so a reload reopens it.
    saved: function (id) { editorHash = "#edit/" + encodeURIComponent(id); history.replaceState(null, "", editorHash); setBack("Form"); refresh(); },
  });
  $("new-form").addEventListener("click", function () { openEditor(null); });

  $("code-done").addEventListener("click", function () { $("code-panel").hidden = true; $("code-value").textContent = ""; });

  $("load-sample").addEventListener("click", async function () {
    $("forms-error").hidden = true;
    var btn = this; window.SVBusy.button(btn, true, "Loading the sample…");
    try {
      var def = await window.SVData.get("/studio/samples/ref-fmkk-sample.json");
      await api("/api/forms", { definition: def });
    } catch (err) { fail("forms-error", err); }
    window.SVBusy.button(btn, false);
  });

  // ---------- insights tab ----------
  function renderInsightsList() {
    var ul = $("insights-list"); ul.textContent = "";
    if (!forms.length) ul.append(el("li", "hint", "No forms yet. Insights appear once a form has answers."));
    forms.forEach(function (f) {
      var li = el("li");
      var a = el("a", "row-card"); a.href = "/insights/" + encodeURIComponent(f.id);
      var ic = el("span", "ic" + (f.responses ? " forest" : "")); ic.append(icon("chart"));
      var txt = el("span", "txt");
      txt.append(el("strong", null, f.title), el("span", null, f.responses ? plural(f.responses, "answer", "answers") + " · " + f.complete + " complete" : "No real answers yet: add made-up test answers from the form's page"));
      a.append(ic, txt, icon("chevron"));
      li.append(a); ul.append(li);
    });
  }

  // ---------- team ----------
  // Plain status for everyone; the technical reason sits behind "Details" for whoever manages the website.
  function mark(id, ok, text, detail) {
    var n = $(id); n.textContent = text; n.className = ok ? "ok" : "bad";
    var li = n.parentNode, old = li.querySelector("details"); if (old) old.remove();
    if (detail) li.append(el("details", { class: "techdetail" }, [el("summary", null, "Details for the website manager"), el("p", null, detail)]));
  }

  // What is stored, so an admin can see at a glance that nothing went missing after an update.
  function dataState(s) {
    if (s.loading) ["data-forms", "data-answers", "data-test", "data-last", "data-since"].forEach(function (id) { $(id).replaceChildren(window.SVBusy.spinner()); });
    if (s.error) $("data-forms").textContent = "Couldn't load";
  }
  function showData(d) {
    {
      var day = function (iso) { return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "None yet"; };
      $("data-forms").textContent = String(d.forms);
      $("data-answers").textContent = String(d.answers);
      $("data-test").textContent = String(d.testAnswers);
      $("data-last").textContent = d.lastAnswer ? day(d.lastAnswer) : "None yet";
      $("data-since").textContent = day(d.since);
    }
  }

  // The backup is built on the server first, which can take a few seconds with many answers.
  $("data-download").addEventListener("click", function (e) {
    e.preventDefault();
    var a = this;
    if (a.classList.contains("is-busy")) return;
    window.SVBusy.run(a, "Preparing the backup…", window.SVBusy.track(fetch(a.href, { credentials: "same-origin" })).then(function (res) {
      if (!res.ok) throw new Error("Couldn't make the backup. Try again.");
      var name = (/filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "") || [])[1] || "subvators-backup.json";
      return res.blob().then(function (b) {
        var u = URL.createObjectURL(b), link = document.createElement("a");
        link.href = u; link.download = name; document.body.append(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(u); }, 1000);
      });
    }).catch(function (err) { window.SVDialog.alert({ title: "The backup wasn't made", body: err.message }); }));
  });

  async function checkConnections() {
    try {
      var h = await window.SVData.get("/api/health", { anyStatus: true, fresh: true });
      var warn = (h.warnings || []).join(" ");
      mark("check-db", h.ok && !warn, !h.ok ? "Not working" : warn ? "Needs attention" : "Working", !h.ok ? (h.problems || []).join(" ") : warn);
      $("data-warning").hidden = !warn;
    } catch (e) { mark("check-db", false, "Can't check while offline"); }
    try { var a = await api("/api/ai/status"); mark("check-ai", a.ok, a.ok ? "Working" : "Not working", a.ok ? "" : a.reason); }
    catch (e) { mark("check-ai", false, "Not working", e.message); }
  }

  function showTemp(name, value) {
    $("temp-for").textContent = "For " + name + ":";
    $("temp-value").textContent = value;
    $("temp-panel").hidden = false;
    $("temp-panel").scrollIntoView({ block: "center" });
  }
  $("temp-done").addEventListener("click", function () { $("temp-panel").hidden = true; $("temp-value").textContent = ""; });

  function alertInline(li, message) {
    var p = li.querySelector(".error") || document.createElement("p");
    p.className = "error"; p.textContent = message; li.append(p);
  }

  function teamState(s) {
    if (s.loading && !members.length) window.SVBusy.skeleton($("members"), "rows", 2, "Loading the team…");
    if (s.error && !members.length) { window.SVBusy.done($("members")); $("members").textContent = ""; }
  }
  function showTeam(data) {
    members = data.members;
    var list = $("members"); window.SVBusy.done(list);
    list.textContent = "";
    data.members.forEach(function (m) {
      var li = document.createElement("li");
      li.id = "member-" + m.email.replace(/[^a-z0-9]/gi, "-");
      var who = el("div", "who");
      who.append(el("strong", null, m.name), el("span", null, m.breakglass ? "Setup account (for getting back in)" : m.email));
      var tags = [];
      if (m.role === "admin") tags.push("Admin");
      if (m.mustReset) tags.push("Must set password");
      if (m.disabled) tags.push("Disabled");
      if (tags.length) who.append(el("span", "tag", tags.join(" · ")));
      var acts = el("div", "acts");
      function act(label, actionName) {
        var b = el("button", "link", label); b.type = "button";
        b.addEventListener("click", async function () {
          if (b.classList.contains("is-busy")) return;
          window.SVBusy.button(b, true, { reset: "Resetting…", disable: "Disabling…", enable: "Enabling…" }[actionName] || "Saving…");
          try {
            var r = await api("/api/team/update", { email: m.email, action: actionName });
            if (r.temporaryPassword) showTemp(m.name, r.temporaryPassword);
          } catch (err) { alertInline(li, err.message); window.SVBusy.button(b, false); }
        });
        acts.append(b);
      }
      if (m.email !== data.you) {
        if (!m.breakglass) act("Reset password", "reset");
        if (!m.breakglass) act(m.role === "admin" ? "Make member" : "Make admin", m.role === "admin" ? "make-member" : "make-admin");
        act(m.disabled ? "Enable" : "Disable", m.disabled ? "enable" : "disable");
      }
      li.append(who, acts);
      list.append(li);
    });
  }

  // ---------- privacy notice and keeping answers (admins) ----------
  var privacyChoices = [], privacyLastRun = null;
  function privacyValue() {
    var m = $("pv-retention").value;
    return { controller: $("pv-controller").value.trim(), contact: $("pv-contact").value.trim(), retentionMonths: m ? Number(m) : null, notice: $("pv-notice").value.trim() };
  }
  function drawPrivacyPreview() {
    var box = $("pv-preview"); box.textContent = "";
    var n = window.SVPrivacyNotice && window.SVPrivacyNotice(privacyValue(), "en");
    if (!n) { box.append(el("p", "hint", "Fill in who is responsible and the contact to see the notice.")); return; }
    box.append(el("p", "pvsum", n.summary));
    n.paragraphs.forEach(function (t) { box.append(el("p", null, t)); });
  }
  function retentionHint() {
    var m = $("pv-retention").value;
    $("pv-retention-hint").textContent = m
      ? "Answers older than this, real and test, are deleted automatically once a day, with their search entries and AI theme groupings." + (privacyLastRun && privacyLastRun.at ? " Last run " + ago(privacyLastRun.at) + (privacyLastRun.deleted ? ", deleted " + plural(privacyLastRun.deleted, "answer", "answers") : "") + "." : "")
      : "Answers stay until someone on the team deletes them or the form.";
  }
  async function loadPrivacy() {
    try {
      var d = await api("/api/team/privacy");
      privacyLastRun = d.lastRun;
      if (!privacyChoices.length) {
        privacyChoices = d.choices;
        d.choices.forEach(function (m) { var o = el("option", null, window.SVPrivacyMonths(m, "en")); o.value = String(m); $("pv-retention").append(o); });
      }
      var p = d.privacy;
      $("pv-controller").value = p.controller || ""; $("pv-contact").value = p.contact || ""; $("pv-notice").value = p.notice || "";
      var m = p.retentionMonths ? String(p.retentionMonths) : "";
      if (m && !privacyChoices.includes(Number(m))) { var o = el("option", null, window.SVPrivacyMonths(Number(m), "en")); o.value = m; $("pv-retention").append(o); }
      $("pv-retention").value = m;
      $("privacy-missing").hidden = Boolean(p.controller);
      retentionHint(); drawPrivacyPreview();
    } catch (err) { fail("privacy-error", err); }
  }
  ["pv-controller", "pv-contact", "pv-notice"].forEach(function (id) { $(id).addEventListener("input", drawPrivacyPreview); });
  $("pv-retention").addEventListener("change", function () { retentionHint(); drawPrivacyPreview(); });
  $("form-privacy").addEventListener("submit", async function (e) {
    e.preventDefault(); $("privacy-error").hidden = true;
    var form = this, value = privacyValue();
    var save = async function (confirmDelete) {
      busy(form, true);
      try {
        var r = await api("/api/team/privacy", { privacy: value, confirmDelete: confirmDelete });
        busy(form, false);
        await loadPrivacy();
        window.SVDialog.alert({ title: "Privacy notice saved", body: (r.privacy.controller ? "Forms now show the notice." : "Forms show no privacy notice.") + (r.deleted ? " " + plural(r.deleted, "answer was", "answers were") + " older than the retention period and have been deleted." : "") });
      } catch (err) {
        busy(form, false);
        if (err.status === 409 && err.data && err.data.needsConfirm) {
          var n = err.data.wouldDelete;
          var yes = await window.SVDialog.confirm({ title: "Delete " + plural(n, "answer", "answers") + " now?", list: [plural(n, "answer is", "answers are") + " older than " + window.SVPrivacyMonths(value.retentionMonths, "en") + ", real and test.", "They are deleted as soon as you save, with their search entries and AI theme groupings.", "From then on, answers are deleted once a day as they pass that age."], note: "This can't be undone. Download a full backup first (under Your data) if the answers might be needed.", ok: "Delete and save", danger: true });
          if (yes) return save(n);
          return;
        }
        fail("privacy-error", err);
      }
    };
    save(0);
  });

  $("form-add").addEventListener("submit", async function (e) {
    e.preventDefault(); $("add-error").hidden = true; busy(this, true);
    try {
      var r = await api("/api/team", { name: $("add-name").value, email: $("add-email").value, role: $("add-admin").checked ? "admin" : "member" });
      $("form-add").reset(); showTemp(r.name, r.temporaryPassword);
    } catch (err) { fail("add-error", err); }
    busy(this, false);
  });

  // ---------- search ----------
  // Instant matching on this phone for forms, people and settings; the server adds matches by
  // meaning (questions and written answers) when /api/search is available.
  var scope = "all", searchTimer = null, searchSeq = 0, lastFocus = null;
  var RECENT_KEY = "sv-recent-searches";
  function recentSearches() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch (e) { return []; } }
  function rememberSearch(q) {
    q = q.trim(); if (q.length < 2) return;
    var list = recentSearches().filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); });
    list.unshift(q);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* private mode */ }
    renderRecentSearches();
  }
  function renderRecentSearches() {
    var list = recentSearches();
    $("recent-searches-sect").hidden = !list.length;
    var box = $("recent-searches"); box.textContent = "";
    list.slice(0, 6).forEach(function (q) {
      var b = el("button", null); b.type = "button"; b.append(icon("history"), document.createTextNode(q));
      b.addEventListener("click", function () { openSearch(q); });
      box.append(b);
    });
  }

  function commands() {
    var list = [
      { kind: "team", icon: "plus", title: "New form", sub: "Start blank or draft with AI", words: "new form create make start survey questionnaire blank draft ai write", run: function () { closeSearch(); openEditor(null); } },
      { kind: "team", icon: "key", title: "Change your password", sub: "Settings · your account", words: "password change account sign security", run: function () { closeSearch(); showReset(true); } },
      { kind: "team", icon: "gear", title: "Connections", sub: "Settings · database and AI status", words: "connections database ai status settings health claude", run: function () { closeSearch(); go("#team"); } },
      { kind: "team", icon: "person", title: "Sign out", sub: "Settings · your account", words: "sign out log logout exit", run: function () { closeSearch(); $("signout").click(); } },
    ];
    if (me && me.role === "admin") list.push({ kind: "team", icon: "team", title: "Add a team member", sub: "Team · creates a temporary password", words: "add new team member person people invite user staff colleague account create", run: function () { closeSearch(); go("#team"); setTimeout(function () { $("add-name").focus(); $("add-member-head").scrollIntoView({ block: "center" }); }, 50); } });
    return list;
  }

  function localMatches(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    var items = [];
    forms.forEach(function (f) {
      var st = statusOf(f);
      items.push({ kind: "forms", icon: f.mode === "self" ? "forms" : "team", title: f.title, sub: "Form · " + st.text + " · " + plural(f.responses, "answer", "answers"), words: f.id + " " + f.mode, tags: "form survey", run: function () { closeSearch(); go("#form/" + encodeURIComponent(f.id)); } });
    });
    members.forEach(function (m) {
      items.push({ kind: "team", icon: "person", title: m.name, sub: "Team · " + (m.role === "admin" ? "admin" : "member") + (m.disabled ? " · disabled" : ""), words: (m.breakglass ? "setup account breakglass" : m.email), tags: "team member person", run: function () { closeSearch(); go("#team"); setTimeout(function () { var n = $("member-" + m.email.replace(/[^a-z0-9]/gi, "-")); if (n) n.scrollIntoView({ block: "center" }); }, 50); } });
    });
    items = items.concat(commands());
    // Each word typed scores where it is found: at the start of a word in the title (3), at the start
    // of a word in the item's own keywords (2), only inside a word (1), or in generic tags such as
    // "team member" that every person has (1). Items that match every word typed come first.
    var wordStart = function (hay, t) { return new RegExp("(^|[^\\p{L}\\p{N}])" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u").test(hay); };
    return items.map(function (it) {
      var title = it.title.toLowerCase(), words = (it.words || "").toLowerCase(), tags = (it.tags || "").toLowerCase();
      var score = 0, hit = 0;
      terms.forEach(function (t) {
        var s = wordStart(title, t) ? 3 : wordStart(words, t) ? 2 : (title + " " + words).indexOf(t) >= 0 ? 1 : wordStart(tags, t) ? 1 : 0;
        if (s) hit++;
        score += s;
      });
      if (title.indexOf(q.toLowerCase()) === 0) score += 2; // the title starts with what was typed
      return { it: it, score: score, all: hit === terms.length };
    }).filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return (b.all - a.all) || (b.score - a.score); })
      .map(function (x) { x.it.all = x.all; return x.it; });
  }

  function resultRow(it) {
    var li = el("li");
    var b = el(it.href ? "a" : "button", "row-card");
    if (it.href) { b.href = it.href; if (it.newTab) { b.target = "_blank"; b.rel = "noopener"; } } else { b.type = "button"; }
    b.addEventListener("click", function () { rememberSearch($("search-q").value); if (it.run) it.run(); });
    var ic = el("span", "ic" + (it.kind === "answers" ? " gold" : "")); ic.append(icon(it.icon));
    var txt = el("span", "txt"); txt.append(el("strong", null, it.title), el("span", null, it.sub));
    b.append(ic, txt, icon(it.newTab ? "open" : "chevron"));
    li.append(b);
    return li;
  }

  function renderResults(q, local, remote, remoteState, extra) {
    var ul = $("search-results"); ul.textContent = "";
    if (!q) {
      $("search-note").textContent = "";
      var recent = recentSearches();
      if (recent.length) {
        ul.append(el("li", "group", "Recently searched"));
        recent.forEach(function (r) { ul.append(resultRow({ kind: "recent", icon: "history", title: r, sub: "Search again", run: function () { openSearch(r); } })); });
      }
      ul.append(el("li", "group", "Recent forms"));
      forms.slice(0, 4).forEach(function (f) { ul.append(resultRow({ kind: "forms", icon: f.mode === "self" ? "forms" : "team", title: f.title, sub: "Form · " + statusOf(f).text, run: function () { closeSearch(); go("#form/" + encodeURIComponent(f.id)); } })); });
      return;
    }
    var inScope = function (it) { return scope === "all" || it.kind === scope || (scope === "forms" && it.kind === "questions"); };
    // Things that match every word typed, then matches by meaning (already in the reranker's order),
    // then things that match only some of the words.
    var shown = local.filter(function (it) { return it.all && inScope(it); })
      .concat((remote || []).filter(inScope))
      .concat(local.filter(function (it) { return !it.all && inScope(it); }));
    var seen = {};
    shown = shown.filter(function (it) { var k = it.kind + "|" + it.title; if (seen[k]) return false; seen[k] = true; return true; });
    var note = plural(shown.length, "result", "results");
    if (remoteState === "loading") note += " · looking for matches by meaning…";
    else if (remoteState === "ok") note += " · matched by meaning, then re-ranked";
    if (extra) note += " · " + extra;
    $("search-note").textContent = note;
    shown.forEach(function (it) { ul.append(resultRow(it)); });
    if (!shown.length && remoteState !== "loading") ul.append(el("li", "hint empty", "Nothing close. Try other words, or another language."));
  }

  async function runSearch() {
    var q = $("search-q").value.trim();
    var seq = ++searchSeq;
    var local = localMatches(q);
    if (!q || q.length < 3 || scope === "team") { renderResults(q, local, null, null); return; }
    renderResults(q, local, null, "loading");
    // The first search after a quiet spell loads the models (up to a minute); say so instead of looking stuck.
    var slow = setTimeout(function () { if (seq === searchSeq) renderResults(q, local, null, "loading", "warming up, the first search can take up to a minute"); }, 4000);
    try {
      var data;
      try { data = await window.SVData.get("/api/search?q=" + encodeURIComponent(q) + "&scope=" + scope, { retry: false }); }
      catch (err) {
        clearTimeout(slow);
        if (seq !== searchSeq) return;
        if (!err.status) throw err;
        renderResults(q, local, null, null, err.status === 404 ? null : (err.data && err.data.error) || "search by meaning isn't available right now"); return;
      }
      clearTimeout(slow);
      if (seq !== searchSeq) return;
      var remote = (data.results || []).map(function (r) {
        var isAnswer = r.kind === "answer";
        return {
          kind: isAnswer ? "answers" : r.kind === "question" ? "questions" : "forms",
          icon: isAnswer ? "quote" : "forms",
          title: isAnswer ? "“" + r.text + "”" : r.text,
          sub: (r.sub || "") + (r.more ? " · +" + r.more + " more like this" : "") + (r.test ? " · test answer" : ""),
          href: isAnswer ? "/insights/" + encodeURIComponent(r.form) + (r.test ? "?test=1" : "") : null,
          run: isAnswer ? null : function () { closeSearch(); go("#form/" + encodeURIComponent(r.form)); },
        };
      });
      renderResults(q, local, remote, "ok", data.note);
    } catch (e) { clearTimeout(slow); if (seq === searchSeq) renderResults(q, local, null, null, "couldn't reach search"); }
  }

  function openSearch(q) {
    lastFocus = document.activeElement;
    $("search").hidden = false;
    document.body.classList.add("sheet-open");
    $("search-q").value = q || "";
    $("search-q").focus();
    runSearch();
  }
  function closeSearch() {
    if ($("search").hidden) return;
    $("search").hidden = true;
    document.body.classList.remove("sheet-open");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $("open-search").addEventListener("click", function () { openSearch(""); });
  $("nav-search").addEventListener("click", function () { openSearch(""); }); // in the nav bar, so search is one tap away on every screen
  $("search-close").addEventListener("click", closeSearch);
  $("search").addEventListener("keydown", function (e) { if (e.key === "Escape") closeSearch(); });
  $("search").addEventListener("click", function (e) { if (e.target === this) closeSearch(); });
  $("search-q").addEventListener("input", function () { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 180); });
  $("search-q").addEventListener("keydown", function (e) { if (e.key === "Enter") { rememberSearch(this.value); var first = $("search-results").querySelector(".row-card"); if (first) first.click(); } });
  document.querySelectorAll("#search-scopes button").forEach(function (b) {
    b.addEventListener("click", function () {
      scope = b.dataset.scope;
      document.querySelectorAll("#search-scopes button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      runSearch();
    });
  });
  // "/" opens search on a laptop, as in most apps.
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !$("view-home").hidden && $("search").hidden && !document.querySelector("dialog[open]") && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(""); }
  });

  renderRecentSearches();
  start();
})();
