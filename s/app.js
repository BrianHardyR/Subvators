// The phone form: one question per screen, saved on the phone, sent when there is signal.
(function () {
  "use strict";

  var app = document.getElementById("app");
  var formId = decodeURIComponent((location.pathname.split("/")[2] || "").trim());
  var params = new URLSearchParams(location.search);
  var preview = Number(params.get("preview")) || 0;
  var form = null;
  var lang = null;
  var state = null; // the interview in progress
  var sending = false;

  // ---------- small helpers ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "on") Object.keys(attrs.on).forEach(function (ev) { n.addEventListener(ev, attrs.on[ev]); });
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (k) { if (k) n.append(k); });
    return n;
  }
  function screen() { document.documentElement.lang = lang || "en"; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; app.textContent = ""; for (var i = 0; i < arguments.length; i++) if (arguments[i]) app.append(arguments[i]); window.scrollTo(0, 0); var h = app.querySelector("h1, h2"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } }
  function tr(t) { if (!t) return ""; if (typeof t === "string") return t; return t[lang] || t[form.languages[0]] || ""; }
  function store(key, value) { try { if (value === undefined) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ } }
  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function uid() { var b = new Uint8Array(16); crypto.getRandomValues(b); return btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  var tokenKey = function () { return "sv-token:" + formId; };
  var draftKey = function () { return "sv-draft:" + formId + (preview ? ":preview" : ""); };

  // ---------- saved interviews (IndexedDB) ----------
  var dbp = null;
  function idb() {
    if (!dbp) dbp = new Promise(function (resolve, reject) {
      var r = indexedDB.open("sv-forms", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("queue", { keyPath: "uid" }); r.result.createObjectStore("refused", { keyPath: "uid" }); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
    return dbp;
  }
  function tx(storeName, mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(storeName, mode); var s = t.objectStore(storeName); var out = fn(s);
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }
  function queued() { return tx("queue", "readonly", function (s) { return s.getAll(); }).then(function (all) { return all.filter(function (r) { return r.form === formId && Boolean(r.test) === Boolean(preview); }); }); }

  // ---------- network ----------
  function setNet() {
    var n = document.getElementById("net");
    n.textContent = navigator.onLine ? "Online" : "Offline: saving on phone";
    n.className = "net" + (navigator.onLine ? "" : " off");
  }
  window.addEventListener("online", function () { setNet(); send(); });
  window.addEventListener("offline", setNet);

  // What the phone is doing with saved interviews, shown on the start screen and after an interview.
  var sendNote = null, problem = null;
  function sendState(kind, n) {
    var box = queueBox && document.body.contains(queueBox) ? queueBox : null;
    if (box) {
      var btn = box.querySelector("button");
      if (kind === "sending") { btn.replaceChildren(el("span", { class: "spin", "aria-hidden": "true" }), el("span", { text: "Sending…" })); btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
      else { btn.textContent = "Send now"; btn.removeAttribute("aria-busy"); }
    }
    if (sendNote && document.body.contains(sendNote)) {
      sendNote.className = "sendnote " + kind;
      sendNote.replaceChildren();
      if (kind === "sending") sendNote.append(el("span", { class: "spin", "aria-hidden": "true" }), el("span", { text: n === 1 ? "Sending it now…" : "Sending " + n + " interviews now…" }));
      else if (kind === "sent") sendNote.append(el("span", { class: "tick", "aria-hidden": "true", text: "✓" }), el("span", { text: "Sent. It's safely with the team." }));
      else if (kind === "offline") sendNote.textContent = "No signal: it will be sent automatically when there is.";
      else if (kind === "waiting") sendNote.textContent = "Couldn't send yet. It's safe on this phone and will try again in a minute.";
      else if (kind === "problem") { sendNote.className = "sendnote problem error"; sendNote.textContent = n; }
    }
    if (queueMsg && document.body.contains(queueMsg)) { queueMsg.hidden = kind !== "problem"; queueMsg.textContent = kind === "problem" ? n : ""; }
  }
  function settle() {
    return queued().then(function (left) {
      if (problem && navigator.onLine) sendState("problem", problem);
      else if (!left.length) sendState("sent");
      else sendState(navigator.onLine ? "waiting" : "offline");
    });
  }

  function send() {
    if (sending || !form) return Promise.resolve();
    if (!navigator.onLine) { settle(); return Promise.resolve(); }
    sending = true; problem = null;
    return queued().then(function (items) {
      if (!items.length) return null;
      sendState("sending", items.length);
      var headers = { "content-type": "application/json" };
      var token = load(tokenKey());
      if (token && token.token) headers.authorization = "Bearer " + token.token;
      return fetch("/api/public/submit", { method: "POST", headers: headers, credentials: "same-origin", body: JSON.stringify({ form: formId, test: Boolean(preview), responses: items.slice(0, 200).map(function (i) { return i.payload; }) }) })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (res.status === 401 && !preview) { store(tokenKey()); problem = "Not sent: this phone needs signing in again. Go back to the start screen and enter your code. The interviews stay saved on this phone."; return null; }
            // A refusal the phone can't fix by waiting (e.g. a withdrawn code): say so instead of "trying again".
            if (!res.ok && res.status !== 429 && res.status < 500) problem = "Not sent: " + (data.error || "the server refused them.") + " The interviews stay saved on this phone.";
            if (!res.ok) throw new Error(data.error || "Could not send.");
            var done = (data.accepted || []).concat((data.rejected || []).map(function (r) { return r.uid; }));
            var refused = data.rejected || [];
            return tx("queue", "readwrite", function (s) { done.forEach(function (u) { s.delete(u); }); })
              .then(function () {
                if (!refused.length) return null;
                problem = (refused.length === 1 ? "1 interview" : refused.length + " interviews") + " couldn't be accepted by the server. Show this message to your supervisor.";
                return tx("refused", "readwrite", function (s) { refused.forEach(function (r) { var item = items.find(function (i) { return i.uid === r.uid; }); if (item) s.put(Object.assign({}, item, { reason: r.reason })); }); });
              });
          });
        });
    }).catch(function () { /* stays saved; tried again when online */ })
      .then(function () { sending = false; refreshQueue(); return settle(); });
  }
  setInterval(function () { if (navigator.onLine) send(); }, 60000);

  // ---------- start ----------
  function boot() {
    setNet();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/s/sw.js").catch(function () {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    if (!formId) return screen(el("h1", { text: "Form not found" }), el("p", { class: "muted", text: "Check the link you were given." }));
    var url = "/api/public/form?id=" + encodeURIComponent(formId) + (preview ? "&preview=" + preview : "");
    fetch(url, { credentials: "same-origin" }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.d.error === "offline" ? "This form hasn't been opened on this phone with signal yet. Open it once with signal, then it works offline." : (x.d.error || "This form isn't available."));
        form = x.d.form;
        // Save it for offline use now. The offline helper only starts saving forms once it's running, which on
        // a phone's first visit is after this fetch; without this a phone that never reloads couldn't open it offline.
        if (window.caches && !preview) caches.open("sv-saved-forms").then(function (c) { return c.put(url, new Response(JSON.stringify(x.d), { headers: { "content-type": "application/json" } })); }).catch(function () {});
        document.getElementById("form-title").textContent = form.title[form.languages[0]];
        document.title = form.title[form.languages[0]] + " - Subvators";
        lang = load("sv-lang:" + formId) || form.languages[0];
        if (form.languages.indexOf(lang) < 0) lang = form.languages[0];
        state = load(draftKey());
        if (state && state.version !== form.version) {
          // The form was updated mid-interview: send what was answered against the version it was started on.
          var old = state; state = null; store(draftKey());
          if (Object.keys(old.answers || {}).length) { keptOld = true; tx("queue", "readwrite", function (s) { s.put(queueItem(old, false, old.answers)); }).catch(function () {}); }
        }
        home();
        send();
      })
      .catch(function (err) { screen(el("h1", { text: "Can't open the form" }), el("p", { class: "muted", text: err.message })); });
  }

  // ---------- home ----------
  function langPicker() {
    if (form.languages.length < 2) return null;
    var names = Object.assign({ en: "English", sw: "Kiswahili", ar: "العربية", fr: "Français", so: "Soomaali", am: "አማርኛ" }, form.languageNames || {});
    return el("div", {}, [
      el("p", { class: "label", text: "Language" }),
      el("div", { class: "langs", role: "radiogroup" }, form.languages.map(function (l) {
        return el("button", { type: "button", class: "choice", role: "radio", "aria-checked": String(l === lang), on: { click: function () { lang = l; store("sv-lang:" + formId, l); if (state) state.lang = l; home(); } } }, [el("span", { class: "mark" }), el("span", { text: names[l] || l })]);
      })),
    ]);
  }

  var queueBox = null, queueMsg = null, keptOld = false;
  function refreshQueue() {
    if (!queueBox || !document.body.contains(queueBox)) return;
    queued().then(function (items) {
      queueBox.querySelector("strong").textContent = String(items.length);
      var self = form.mode === "self";
      queueBox.querySelector("span").textContent = self ? (items.length === 1 ? "answer waiting to send" : "sets of answers waiting to send") : (items.length === 1 ? "interview waiting to send" : "interviews waiting to send");
      queueBox.hidden = self && !items.length;
      queueBox.querySelector("button").disabled = !items.length || !navigator.onLine;
    });
  }

  function home() {
    var needCode = form.mode === "interviewer" && !preview && !(load(tokenKey()) || {}).token;
    if (needCode) return signIn();
    var who = load(tokenKey());
    queueBox = el("div", { class: "queue", hidden: form.mode === "self" ? "" : null }, [
      el("div", {}, [el("strong", { text: "0" }), el("br"), el("span", { class: "muted", text: "interviews waiting to send" })]),
      el("button", { type: "button", class: "button outline", text: "Send now", on: { click: send } }),
    ]);
    screen(
      preview ? el("p", { class: "note", text: "Test mode: answers are kept apart from real results." }) : null,
      el("h1", { text: tr(form.title) }),
      form.intro ? el("p", { class: "muted", text: tr(form.intro) }) : null,
      who && who.name ? el("p", { class: "muted", text: "Enumerator: " + who.name }) : null,
      langPicker(),
      firstTime(),
      keptOld ? el("p", { class: "note", text: "The form was updated, so the interview you hadn't finished was saved as incomplete and will be sent with the others." }) : null,
      el("button", { type: "button", class: "button", text: state ? "Continue the interview" : (form.mode === "interviewer" ? "Start an interview" : "Start"), on: { click: begin } }),
      state ? el("button", { type: "button", class: "link", text: "Discard it and start again", on: { click: function () { state = null; store(draftKey()); begin(); } } }) : null,
      queueBox,
      (queueMsg = el("p", { class: "error", role: "alert", hidden: "" })),
      iphoneHint(),
      who && who.name ? el("button", { type: "button", class: "link", text: "Not " + who.name + "? Sign out this phone", on: { click: function () { store(tokenKey()); home(); } } }) : null
    );
    refreshQueue();
  }

  // A short "how this works" card the first time this phone opens any form. "Got it" hides it for good.
  function firstTime() {
    if (load("sv-howto")) return null;
    var steps = form.mode === "interviewer"
      ? ["Choose the language, then tap “Start an interview”.", "Read each question aloud and tap the answer given. “Back” fixes a mistake.", "Answers are saved on this phone and sent by themselves when there is signal, so you can keep working offline."]
      : ["It takes a few minutes. Tap an answer, then “Next”.", "“Back” lets you change an answer, and you can stop at any time.", "If you're interrupted, your answers stay on this phone until you come back."];
    var box = el("section", { class: "howto", "aria-label": "How this works" }, [
      el("h2", { text: "How this works" }),
      el("ol", {}, steps.map(function (t) { return el("li", { text: t }); })),
      el("button", { type: "button", class: "link", text: "Got it", on: { click: function () { store("sv-howto", 1); box.remove(); } } }),
    ]);
    return box;
  }

  // Safari can delete a website's saved data after about 7 days without a visit, which could include
  // interviews not yet sent. A form added to the home screen keeps its data, so ask enumerators on iPhone to do that.
  function iphoneHint() {
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var installed = window.navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    if (!ios || installed || form.mode !== "interviewer") return null;
    return el("p", { class: "note", text: "On iPhone: tap the Share button, then “Add to Home Screen”, and open the form from there. Otherwise Safari may delete interviews that haven't been sent after about a week." });
  }

  function signIn() {
    var err = el("p", { class: "error", role: "alert", hidden: "" });
    var input = el("input", { type: "text", id: "code", autocomplete: "off", autocapitalize: "none", spellcheck: "false", inputmode: "text", placeholder: "abc-123" });
    var f = el("form", { novalidate: "" }, [
      el("label", { for: "code", class: "label", text: "Enumerator code" }), input, err,
      el("button", { type: "submit", class: "button", text: "Sign in this phone" }),
    ]);
    f.addEventListener("submit", function (e) {
      e.preventDefault(); err.hidden = true;
      var btn = f.querySelector("button");
      if (btn.getAttribute("aria-busy")) return;
      btn.replaceChildren(el("span", { class: "spin", "aria-hidden": "true" }), el("span", { text: "Checking the code…" })); btn.disabled = true; btn.setAttribute("aria-busy", "true");
      var reset = function () { btn.textContent = "Sign in this phone"; btn.disabled = false; btn.removeAttribute("aria-busy"); };
      fetch("/api/public/enumerator", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ form: formId, code: input.value }) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "Could not sign in."); return d; }); })
        .then(function (d) { store(tokenKey(), { token: d.token, name: d.name }); home(); send(); })
        .catch(function (x) { reset(); err.textContent = navigator.onLine ? x.message : "Signing in needs signal once. After that the phone works offline."; err.hidden = false; });
    });
    screen(el("h1", { text: tr(form.title) }), el("p", { class: "muted", text: "Enter the code your supervisor gave you. You only need to do this once on this phone." }), f);
  }

  // ---------- the interview ----------
  function isShown(q, answers) {
    if (!q.showIf) return true;
    var ref = Object.keys(q.showIf)[0]; var want = [].concat(q.showIf[ref]); var a = answers[ref];
    return Array.isArray(a) ? a.some(function (v) { return want.indexOf(v) >= 0; }) : want.indexOf(a) >= 0;
  }
  function visible() { return form.questions.filter(function (q) { return isShown(q, state.answers); }); }
  function save() { store(draftKey(), state); }

  function begin() {
    if (!state) {
      state = { uid: uid(), version: form.version, lang: lang, started: new Date().toISOString(), answers: {}, at: 0 };
      if (form.mode === "interviewer" && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(function (p) { state.lat = p.coords.latitude; state.lng = p.coords.longitude; save(); }, function () {}, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
      }
      save();
    }
    ask();
  }

  function answered(q) {
    var a = state.answers[q.id];
    if (a === undefined || a === null || a === "" || (Array.isArray(a) && !a.length)) return false;
    var hasOther = a === "other" || (Array.isArray(a) && a.indexOf("other") >= 0);
    return !(hasOther && !String(state.answers[q.id + "_other"] || "").trim());
  }
  function inRange(q) {
    var a = state.answers[q.id];
    return q.type !== "number" || a === undefined || (Number.isFinite(a) && (q.min == null || a >= q.min) && (q.max == null || a <= q.max));
  }
  function rangeText(q) {
    if (q.min != null && q.max != null) return "Enter a number from " + q.min + " to " + q.max + ".";
    return q.min != null ? "Enter a number of at least " + q.min + "." : "Enter a number no bigger than " + q.max + ".";
  }
  function ends(q) { var a = state.answers[q.id]; return Boolean(q.endIf) && q.endIf.indexOf(a) >= 0; }

  function ask() {
    var list = visible();
    if (state.at >= list.length) return finish(true);
    var q = list[state.at];
    var progress = document.getElementById("progress");
    progress.hidden = false;
    document.getElementById("progress-bar").style.width = Math.round((state.at / list.length) * 100) + "%";
    var next = el("button", { type: "button", class: "button", on: { click: function () { if (ends(q)) return finish(false); state.at++; save(); ask(); } } });
    function update() {
      next.disabled = (q.required && !answered(q)) || !inRange(q);
      if (rangeMsg) rangeMsg.hidden = inRange(q);
      next.textContent = ends(q) ? "Finish" : (state.at === list.length - 1 ? "Finish" : "Next");
    }
    var rangeMsg = q.type === "number" && (q.min != null || q.max != null) ? el("p", { class: "error", role: "alert", text: rangeText(q), hidden: "" }) : null;
    var body = input(q, function () { save(); update(); });
    update();
    var back = el("button", { type: "button", class: "button outline", text: "Back", on: { click: function () { if (state.at === 0) { progress.hidden = true; return home(); } state.at--; save(); ask(); } } });
    var stop = el("button", { type: "button", class: "link", text: "Stop the interview here", on: { click: function () {
      if (stop.dataset.sure) return finish(false);
      stop.dataset.sure = "1"; stop.textContent = "Tap again to stop and save what was answered";
    } } });
    screen(
      el("p", { class: "label", text: "Question " + (state.at + 1) + " of " + list.length }),
      el("h2", { text: tr(q.text), id: "qtext" }),
      q.note ? el("p", { class: "note", text: tr(q.note) }) : null,
      body,
      rangeMsg,
      el("div", { class: "nav" }, [back, next]),
      state.at > 0 ? stop : null
    );
  }

  function choiceList(q, multi, onChange) {
    var opts = (q.options || []).map(function (o) { return { id: o.id, label: tr(o.label) }; });
    if (q.other) opts.push({ id: "other", label: lang === "sw" ? "Nyingine" : "Other" });
    var otherBox = q.other ? el("input", { type: "text", "aria-label": "Please specify", placeholder: "Please specify", value: state.answers[q.id + "_other"] || "" }) : null;
    if (otherBox) otherBox.addEventListener("input", function () { state.answers[q.id + "_other"] = otherBox.value; onChange(); });
    var wrap = el("div", { class: "choices", role: multi ? "group" : "radiogroup", "aria-labelledby": "qtext" });
    function paint() {
      var a = state.answers[q.id];
      Array.prototype.forEach.call(wrap.children, function (b) { b.setAttribute("aria-checked", String(multi ? (a || []).indexOf(b.dataset.id) >= 0 : a === b.dataset.id)); });
      if (otherBox) otherBox.hidden = !(multi ? (a || []).indexOf("other") >= 0 : a === "other");
    }
    opts.forEach(function (o) {
      wrap.append(el("button", { type: "button", class: "choice" + (multi ? " multi" : ""), role: multi ? "checkbox" : "radio", "data-id": o.id, on: { click: function () {
        if (multi) { var a = (state.answers[q.id] || []).slice(); var i = a.indexOf(o.id); if (i >= 0) a.splice(i, 1); else a.push(o.id); state.answers[q.id] = a; }
        else state.answers[q.id] = o.id;
        paint(); onChange();
        if (otherBox && !otherBox.hidden && o.id === "other") otherBox.focus();
      } } }, [el("span", { class: "mark" }), el("span", { text: o.label })]));
    });
    paint();
    return el("div", { class: "choices" }, [wrap, otherBox]);
  }

  function input(q, onChange) {
    if (q.type === "one" || q.type === "scale") return choiceList(q, false, onChange);
    if (q.type === "many") return choiceList(q, true, onChange);
    if (q.type === "consent") return choiceList({ id: q.id, options: [{ id: "yes", label: lang === "sw" ? "Ndiyo" : "Yes" }, { id: "no", label: lang === "sw" ? "Hapana" : "No" }] }, false, onChange);
    if (q.type === "score") {
      var grid = el("div", { class: "scores", role: "radiogroup", "aria-labelledby": "qtext" });
      for (var n = 0; n <= 10; n++) (function (v) {
        grid.append(el("button", { type: "button", class: "choice", role: "radio", "aria-checked": String(state.answers[q.id] === v), "aria-label": String(v), on: { click: function () { state.answers[q.id] = v; Array.prototype.forEach.call(grid.children, function (b, i) { b.setAttribute("aria-checked", String(i === v)); }); onChange(); } } }, [el("span", { class: "mark" }), el("span", { text: String(v) })]));
      })(n);
      return el("div", {}, [grid, el("div", { class: "ends" }, [el("span", { text: "0 Not at all" }), el("span", { text: "10 Extremely" })])]);
    }
    if (q.type === "number") {
      var num = el("input", { type: "number", inputmode: "decimal", "aria-labelledby": "qtext", value: state.answers[q.id] != null ? state.answers[q.id] : "", min: q.min, max: q.max });
      num.addEventListener("input", function () { state.answers[q.id] = num.value === "" ? undefined : Number(num.value); onChange(); });
      return num;
    }
    var ta = el("textarea", { "aria-labelledby": "qtext" });
    ta.value = state.answers[q.id] || "";
    ta.addEventListener("input", function () { state.answers[q.id] = ta.value; onChange(); });
    return ta;
  }

  function queueItem(st, complete, answers) {
    var payload = { uid: st.uid, version: st.version, lang: st.lang, started: st.started, finished: new Date().toISOString(), complete: complete, answers: answers, lat: st.lat, lng: st.lng };
    return { uid: st.uid, form: formId, test: Boolean(preview), payload: payload, savedAt: payload.finished };
  }

  function finish(complete) {
    document.getElementById("progress").hidden = true;
    var shown = visible();
    var clean = {};
    shown.forEach(function (q) { if (state.answers[q.id] !== undefined) clean[q.id] = state.answers[q.id]; if (state.answers[q.id + "_other"]) clean[q.id + "_other"] = state.answers[q.id + "_other"]; });
    var item = queueItem(state, complete, clean);
    tx("queue", "readwrite", function (s) { s.put(item); }).then(function () {
      state = null; store(draftKey());
      screen(
        el("div", { class: "done-mark", "aria-hidden": "true" }),
        el("h1", { text: form.mode === "self" ? "Thank you" : "Saved on this phone" }),
        (sendNote = el("p", { class: "sendnote", role: "status", "aria-live": "polite", text: navigator.onLine ? "Sending it now…" : "No signal: it will be sent automatically when there is." })),
        el("button", { type: "button", class: "button", text: form.mode === "interviewer" ? "Start the next interview" : "Done", on: { click: function () { if (form.mode === "interviewer") begin(); else home(); } } }),
        el("button", { type: "button", class: "link", text: "Back to the start screen", on: { click: home } })
      );
      send();
    }).catch(function () {
      screen(el("h1", { text: "Couldn't save" }), el("p", { class: "error", text: "This phone wouldn't store the interview. Keep this screen open and contact your supervisor." }));
    });
  }

  boot();
})();
