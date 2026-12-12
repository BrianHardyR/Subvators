// Studio: sign in, forced password change, forms, team management.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var views = ["view-login", "view-reset", "view-home", "view-editor"];

  function show(id) {
    $("loading").hidden = true;
    views.forEach(function (v) { $(v).hidden = v !== id; });
    $("signout").hidden = id === "view-login";
    var first = $(id).querySelector("input");
    if (first) first.focus();
  }

  async function api(path, body) {
    var res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" } : { credentials: "same-origin" });
    var data = {};
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { status: res.status, warnings: data.warnings, errors: data.errors });
    return data;
  }

  function fail(id, err) { $(id).textContent = err.message; $(id).hidden = false; }
  function busy(form, on) { form.querySelector("button[type=submit]").disabled = on; }

  function route(user) {
    if (!user) { showSetupProblems(); return show("view-login"); }
    if (user.mustReset) return show("view-reset");
    $("hello").textContent = "Hello, " + user.name.split(" ")[0];
    show("view-home");
    if (user.role === "admin") { $("team-panel").hidden = false; loadTeam(); }
    checkConnections();
    loadForms();
  }

  async function showSetupProblems() {
    try {
      var h = await (await fetch("/api/health")).json();
      if (h.problems && h.problems.length) { $("login-error").textContent = "Setup needed: " + h.problems.join(" "); $("login-error").hidden = false; }
    } catch (e) { /* offline */ }
  }

  async function start() {
    try { route(await api("/api/auth/me")); }
    catch (e) { route(null); }
  }

  $("form-login").addEventListener("submit", async function (e) {
    e.preventDefault(); $("login-error").hidden = true; busy(this, true);
    try { route(await api("/api/auth/login", { email: $("login-email").value, password: $("login-password").value })); $("form-login").reset(); }
    catch (err) { fail("login-error", err); }
    busy(this, false);
  });

  $("form-reset").addEventListener("submit", async function (e) {
    e.preventDefault(); $("reset-error").hidden = true;
    if ($("reset-next").value !== $("reset-again").value) return fail("reset-error", new Error("The two new passwords don't match."));
    busy(this, true);
    try { route(await api("/api/auth/password", { current: $("reset-current").value, next: $("reset-next").value })); $("form-reset").reset(); }
    catch (err) { fail("reset-error", err); }
    busy(this, false);
  });

  $("signout").addEventListener("click", async function () {
    try { await api("/api/auth/logout", {}); } catch (e) { /* signed out anyway */ }
    $("team-panel").hidden = true; $("temp-panel").hidden = true; $("code-panel").hidden = true; route(null);
  });

  function mark(id, ok, text) { $(id).textContent = text; $(id).className = ok ? "ok" : "bad"; }

  async function checkConnections() {
    try {
      var h = await (await fetch("/api/health")).json();
      mark("check-db", h.ok, h.ok ? "Connected" : (h.problems || []).join(" ") || "Not reachable");
    } catch (e) { mark("check-db", false, "Not reachable"); }
    try { var a = await api("/api/ai/status"); mark("check-ai", a.ok, a.ok ? "Connected" : a.reason); }
    catch (e) { mark("check-ai", false, e.message); }
  }

  function showTemp(name, value) {
    $("temp-for").textContent = "For " + name + ":";
    $("temp-value").textContent = value;
    $("temp-panel").hidden = false;
    $("temp-panel").scrollIntoView({ block: "center" });
  }
  $("temp-done").addEventListener("click", function () { $("temp-panel").hidden = true; $("temp-value").textContent = ""; });

  async function loadTeam() {
    var data;
    try { data = await api("/api/team"); } catch (err) { return; }
    var list = $("members");
    list.textContent = "";
    data.members.forEach(function (m) {
      var li = document.createElement("li");
      var who = document.createElement("div"); who.className = "who";
      var name = document.createElement("strong"); name.textContent = m.name;
      var mail = document.createElement("span"); mail.textContent = m.breakglass ? "Recovery account" : m.email;
      who.append(name, mail);
      var tags = [];
      if (m.role === "admin") tags.push("Admin");
      if (m.mustReset) tags.push("Must set password");
      if (m.disabled) tags.push("Disabled");
      if (tags.length) { var t = document.createElement("span"); t.className = "tag"; t.textContent = tags.join(" · "); who.append(t); }
      var acts = document.createElement("div"); acts.className = "acts";
      function act(label, action) {
        var b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = label;
        b.addEventListener("click", async function () {
          try {
            var r = await api("/api/team/update", { email: m.email, action: action });
            if (r.temporaryPassword) showTemp(m.name, r.temporaryPassword);
            loadTeam();
          } catch (err) { alertInline(li, err.message); }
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


  // ---------- forms ----------
  function linkTo(href, label) { var a = document.createElement("a"); a.href = href; a.textContent = label; a.target = "_blank"; a.rel = "noopener"; return a; }
  function button(label, fn, danger) { var b = document.createElement("button"); b.type = "button"; b.className = "link" + (danger ? " danger" : ""); b.textContent = label; b.addEventListener("click", fn); return b; }

  async function loadForms() {
    $("forms-error").hidden = true;
    var data;
    try { data = await api("/api/forms"); } catch (err) { return fail("forms-error", err); }
    var list = $("forms");
    list.textContent = "";
    $("load-sample").hidden = data.forms.some(function (f) { return f.id === "ref-fmkk-sample"; });
    if (!data.forms.length) {
      var empty = document.createElement("li"); empty.textContent = "No forms yet."; list.append(empty);
    }
    data.forms.forEach(function (f) {
      var li = document.createElement("li");
      var who = document.createElement("div"); who.className = "who";
      var name = document.createElement("strong"); name.textContent = f.title;
      var meta = document.createElement("span");
      meta.textContent = (f.mode === "interviewer" ? "Interviewer-led" : "Self-completed") + " · " + f.responses + " responses (" + f.complete + " complete)";
      var tag = document.createElement("span"); tag.className = "tag";
      tag.textContent = f.published ? "Live: version " + f.published + (f.latest > f.published ? " · draft version " + f.latest + " not yet published" : "") : "Draft, not yet live";
      who.append(name, meta, tag);
      var acts = document.createElement("div"); acts.className = "acts";
      acts.append(linkTo("/s/" + encodeURIComponent(f.id) + "?preview=" + f.latest, "Test on this phone"));
      if (f.published) acts.append(linkTo("/s/" + encodeURIComponent(f.id), "Open live form"));
      acts.append(linkTo("/insights/" + encodeURIComponent(f.id), "Insights"));
      acts.append(button("Edit", function () { openEditor(f.id); }));
      acts.append(button("Add 300 made-up test answers", async function () {
        try { var r = await api("/api/forms/sample-answers", { id: f.id, count: 300 }); window.open("/insights/" + encodeURIComponent(f.id) + "?test=1&version=" + r.version, "_blank", "noopener"); }
        catch (err) { alertInline(li, err.message); }
      }));
      if (f.published && f.latest > f.published) acts.append(button("Discard draft version " + f.latest, async function () {
        if (!window.confirm("Discard draft version " + f.latest + " of \u201c" + f.title + "\u201d? The live version " + f.published + " stays as it is.")) return;
        try { await api("/api/forms/delete", { id: f.id, version: f.latest }); loadForms(); } catch (err) { alertInline(li, err.message); }
      }, true));
      if (!f.responses) acts.append(button("Delete form", async function () {
        if (!window.confirm("Delete \u201c" + f.title + "\u201d completely? Its versions, enumerator codes and test answers are removed. This can't be undone.")) return;
        try { await api("/api/forms/delete", { id: f.id }); loadForms(); } catch (err) { alertInline(li, err.message); }
      }, true));
      if (f.published !== f.latest) acts.append(button("Publish version " + f.latest, function () { publish(f, false, li); }));
      if (f.mode === "interviewer" && f.published) acts.append(button("Enumerators", function () { toggleEnumerators(f, li); }));
      li.append(who, acts);
      list.append(li);
    });
  }

  async function publish(f, override, li) {
    try {
      await api("/api/forms/publish", { id: f.id, version: f.latest, override: override });
      loadForms();
    } catch (err) {
      if (err.status === 409 && !override && window.confirm(err.message + "\n\n" + (err.warnings || []).join("\n"))) return publish(f, true, li);
      alertInline(li, err.message);
    }
  }

  async function toggleEnumerators(f, li) {
    var box = li.querySelector(".enumerators");
    if (box) { box.remove(); return; }
    box = document.createElement("div"); box.className = "enumerators";
    li.append(box);
    var data;
    try { data = await api("/api/forms/enumerators?form=" + encodeURIComponent(f.id)); } catch (err) { return alertInline(li, err.message); }
    var ul = document.createElement("ul"); ul.className = "plain";
    data.enumerators.forEach(function (e) {
      var row = document.createElement("li");
      var t = document.createElement("span"); t.textContent = e.name + " · " + e.responses + " sent" + (e.active ? "" : " · withdrawn");
      row.append(t, button(e.active ? "Withdraw code" : "Restore code", async function () {
        try { await api("/api/forms/enumerators", { form: f.id, id: e.id, active: !e.active }); box.remove(); toggleEnumerators(f, li); } catch (err) { alertInline(li, err.message); }
      }));
      ul.append(row);
    });
    var form = document.createElement("form"); form.noValidate = true; form.className = "inline";
    var label = document.createElement("label"); label.textContent = "Enumerator's name"; label.htmlFor = "enum-" + f.id;
    var input = document.createElement("input"); input.id = "enum-" + f.id; input.type = "text"; input.autocomplete = "off";
    var go = document.createElement("button"); go.type = "submit"; go.className = "button"; go.textContent = "Issue a code";
    form.append(label, input, go);
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      try {
        var r = await api("/api/forms/enumerators", { form: f.id, name: input.value });
        $("code-for").textContent = "For " + r.name + " (form link: " + location.origin + "/s/" + f.id + "):";
        $("code-value").textContent = r.code;
        $("code-panel").hidden = false; $("code-panel").scrollIntoView({ block: "center" });
        box.remove(); toggleEnumerators(f, li);
      } catch (err) { alertInline(li, err.message); }
    });
    box.append(ul, form);
  }
  function openEditor(id) { show("view-editor"); window.scrollTo(0, 0); if (id) window.SVEditor.open(id); else window.SVEditor.create(); }
  window.SVEditor.init($("view-editor"), function () { show("view-home"); loadForms(); window.scrollTo(0, 0); });
  $("new-form").addEventListener("click", function () { openEditor(null); });

  $("code-done").addEventListener("click", function () { $("code-panel").hidden = true; $("code-value").textContent = ""; });

  $("load-sample").addEventListener("click", async function () {
    $("forms-error").hidden = true;
    try {
      var def = await (await fetch("/studio/samples/ref-fmkk-sample.json")).json();
      await api("/api/forms", { definition: def });
      loadForms();
    } catch (err) { fail("forms-error", err); }
  });

  function alertInline(li, message) {
    var p = li.querySelector(".error") || document.createElement("p");
    p.className = "error"; p.textContent = message; li.append(p);
  }

  $("form-add").addEventListener("submit", async function (e) {
    e.preventDefault(); $("add-error").hidden = true; busy(this, true);
    try {
      var r = await api("/api/team", { name: $("add-name").value, email: $("add-email").value, role: $("add-admin").checked ? "admin" : "member" });
      $("form-add").reset(); showTemp(r.name, r.temporaryPassword); loadTeam();
    } catch (err) { fail("add-error", err); }
    busy(this, false);
  });

  start();
})();
