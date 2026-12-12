// Studio: sign in, forced password change, team management.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var views = ["view-login", "view-reset", "view-home"];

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
    if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { status: res.status });
    return data;
  }

  function fail(id, err) { $(id).textContent = err.message; $(id).hidden = false; }
  function busy(form, on) { form.querySelector("button[type=submit]").disabled = on; }

  function route(user) {
    if (!user) return show("view-login");
    if (user.mustReset) return show("view-reset");
    $("hello").textContent = "Hello, " + user.name.split(" ")[0];
    show("view-home");
    if (user.role === "admin") { $("team-panel").hidden = false; loadTeam(); }
    checkConnections();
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
    $("team-panel").hidden = true; $("temp-panel").hidden = true; route(null);
  });

  function mark(id, ok, text) { $(id).textContent = text; $(id).className = ok ? "ok" : "bad"; }

  async function checkConnections() {
    try { var h = await api("/api/health"); mark("check-db", h.ok, h.ok ? "Connected" : "Not reachable"); }
    catch (e) { mark("check-db", false, "Not reachable"); }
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
