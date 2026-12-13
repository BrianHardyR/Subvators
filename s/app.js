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
  var privacy = null; // the organisation's privacy notice settings, sent with the form
  var closesAt = null; // when the team set the form to close (the phone stops starting interviews then)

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
  // A tracked link (?l=code) is remembered on the phone, so answers saved offline still count for it.
  var LINK = /^[a-z0-9]{4,12}$/;
  if (LINK.test(params.get("l") || "")) store("sv-link:" + formId, params.get("l"));
  function signedIn() { return Boolean((load(tokenKey()) || {}).token); }
  // Interviews on this phone are an enumerator's: always on interviewer-led forms, and on forms for
  // both once the phone is signed in with a code. Otherwise a respondent is filling it in.
  function byEnumerator() { return form.mode === "interviewer" || (form.mode === "both" && signedIn()); }
  var draftKey = function () { return "sv-draft:" + formId + (preview ? ":preview" : ""); };

  // ---------- data: TanStack Query (vendor/tanstack-query-core.min.js) ----------
  // The form is a query and each finished interview is a mutation, all in one TanStack cache. After every
  // change the cache is written to this phone's storage (IndexedDB), and an interview only counts as saved
  // once that write has finished. When the form opens again (after a restart, with or without signal) the
  // saved cache is restored, and interviews still waiting carry on sending as soon as there is signal.
  var T = window.TanStackQueryCore;
  var qc = new T.QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, networkMode: "always" } } });
  qc.mount(); // follows the phone going on and offline
  var noop = function () {};

  // Signal problems, overloaded or busy servers: keep trying. A refusal (withdrawn code, sign in again): stop and say so.
  function sendable(err) { return !err || !err.status || err.status === 429 || err.status >= 500; }
  qc.setMutationDefaults(["submit"], {
    mutationFn: submitOne,
    networkMode: "online", // waits, paused, while there is no signal
    retry: function (count, err) { return sendable(err); },
    retryDelay: function (n) { return Math.min(60000, 2000 * Math.pow(2, n)); },
    scope: { id: "submit" }, // one at a time, oldest first
    gcTime: Infinity,
  });

  function postJSON(path, body, headers) {
    return fetch(path, { method: "POST", headers: Object.assign({ "content-type": "application/json" }, headers || {}), credentials: "same-origin", body: JSON.stringify(body) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
        return data;
      }); });
  }
  function getJSON(path) {
    return fetch(path, { credentials: "same-origin" }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw Object.assign(new Error(data.error || "This form isn't available."), { status: res.status, data: data });
      return data;
    }); });
  }

  // Sends one saved interview (each has its own id, so sending twice is harmless).
  function submitOne(item) {
    var token = load("sv-token:" + item.form);
    // A respondent's answers go without the code, even from a phone an enumerator later signed in on.
    var auth = !item.test && item.payload.by !== "respondent" && token && token.token ? { authorization: "Bearer " + token.token } : {};
    return postJSON("/api/public/submit", { form: item.form, test: Boolean(item.test), responses: [item.payload] }, auth)
      .then(function (data) {
        var no = (data.rejected || []).find(function (r) { return r.uid === item.uid; });
        return no ? { refused: no.reason || "refused" } : { sent: true };
      }, function (err) {
        if (err.status === 401 && !item.test) store("sv-token:" + item.form); // ask for the code again
        throw err;
      });
  }

  // ----- the copy on this phone -----
  var dbp = null;
  function idb() {
    if (!dbp) dbp = new Promise(function (resolve, reject) {
      var r = indexedDB.open("sv-forms", 2);
      r.onupgradeneeded = function () {
        var d = r.result;
        // "queue" and "refused" held interviews before TanStack; kept only to move them across.
        if (!d.objectStoreNames.contains("queue")) d.createObjectStore("queue", { keyPath: "uid" });
        if (!d.objectStoreNames.contains("refused")) d.createObjectStore("refused", { keyPath: "uid" });
        if (!d.objectStoreNames.contains("cache")) d.createObjectStore("cache");
      };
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
        t.onabort = function () { reject(t.error); };
      });
    });
  }
  function isSubmit(m) { return Boolean(m.options.mutationKey && m.options.mutationKey[0] === "submit"); }
  function refusedM(m) { return m.state.status === "success" && m.state.data && m.state.data.refused; }
  // Kept on the phone: interviews not yet accepted, ones the server refused (for the supervisor), and forms.
  function snapshot() {
    var saved = T.dehydrate(qc, {
      shouldDehydrateMutation: function (m) { return isSubmit(m) && (m.state.status !== "success" || refusedM(m)); },
      shouldDehydrateQuery: function (q) { return q.queryKey[0] === "form" && !q.queryKey[2] && q.state.data !== undefined; },
    });
    return JSON.parse(JSON.stringify(saved)); // plain data only
  }
  var writing = Promise.resolve();
  function persist() {
    var w = writing.then(function () { var snap = snapshot(); return tx("cache", "readwrite", function (s) { s.put(snap, "state"); }); });
    writing = w.catch(noop);
    return w;
  }
  // Brings back the saved cache. Interviews that hadn't been accepted wait to be sent again.
  function restore() {
    return tx("cache", "readonly", function (s) { return s.get("state"); }).then(function (saved) {
      if (saved) {
        (saved.mutations || []).forEach(function (m) {
          if (m.state.status !== "success") Object.assign(m.state, { status: "pending", isPaused: true, error: null, failureReason: null });
        });
        T.hydrate(qc, saved);
      }
      return moveOldQueue();
    }).catch(noop);
  }
  function have(id) { return qc.getMutationCache().getAll().some(function (m) { return m.state.variables && m.state.variables.uid === id; }); }
  // Interviews saved by the version of this app before TanStack: move them into the cache, then clear the old stores.
  function moveOldQueue() {
    return Promise.all([tx("queue", "readonly", function (s) { return s.getAll(); }), tx("refused", "readonly", function (s) { return s.getAll(); })]).then(function (r) {
      var waitingOld = r[0] || [], refusedOld = r[1] || [];
      if (!waitingOld.length && !refusedOld.length) return null;
      waitingOld.forEach(function (item) { if (!have(item.uid)) start(item); });
      var gone = refusedOld.filter(function (i) { return !have(i.uid); }).map(function (i) {
        var item = { uid: i.uid, form: i.form, test: i.test, payload: i.payload, savedAt: i.savedAt };
        return { mutationKey: ["submit"], scope: { id: "submit" }, state: { context: undefined, data: { refused: i.reason || "refused" }, error: null, failureCount: 0, failureReason: null, isPaused: false, status: "success", variables: item, submittedAt: Date.parse(i.savedAt) || Date.now() } };
      });
      if (gone.length) T.hydrate(qc, { mutations: gone, queries: [] });
      return persist().then(function () { return tx("queue", "readwrite", function (s) { s.clear(); }); }).then(function () { return tx("refused", "readwrite", function (s) { s.clear(); }); });
    });
  }

  // ----- interviews waiting to send -----
  function start(item) { var m = qc.getMutationCache().build(qc, { mutationKey: ["submit"] }); m.execute(item).catch(noop); return m; }
  // Saves a finished interview: resolves once it is stored on this phone (and it starts sending if it can).
  function enqueue(item) { start(item); return persist(); }
  // "Send now", coming back online, signing in again: retry the ones that were refused for a fixable reason too.
  function sendAll() {
    var cache = qc.getMutationCache();
    cache.getAll().filter(function (m) { return isSubmit(m) && m.state.status === "error"; }).forEach(function (m) { var v = m.state.variables; cache.remove(m); start(v); });
    return qc.resumePausedMutations().catch(noop);
  }
  function mine(m) { var v = m.state.variables; return isSubmit(m) && v && v.form === formId && Boolean(v.test) === Boolean(preview); }
  function waitingHere() { return qc.getMutationCache().getAll().filter(function (m) { return mine(m) && m.state.status !== "success"; }); }

  qc.getMutationCache().subscribe(function (ev) {
    var m = ev.mutation;
    if (!m || !isSubmit(m)) return;
    if (ev.type === "updated" && m.state.status === "success" && !refusedM(m)) qc.getMutationCache().remove(m); // accepted: nothing left to keep
    if (ev.type === "updated" || ev.type === "removed") persist().catch(noop);
    show();
  });
  qc.getQueryCache().subscribe(function (ev) { if (ev.type === "updated" && ev.query.queryKey[0] === "form") persist().catch(noop); });
  window.addEventListener("online", function () { setNet(); sendAll(); });
  window.addEventListener("offline", function () { setNet(); show(); });
  setInterval(function () { if (navigator.onLine) sendAll(); }, 60000);

  // ---------- network ----------
  function setNet() {
    var n = document.getElementById("net");
    n.textContent = navigator.onLine ? "Online" : "Offline: saving on phone";
    n.className = "net" + (navigator.onLine ? "" : " off");
  }

  // What the phone is doing with saved interviews: the note after an interview (about that interview)
  // and the box on the start screen (about all of them).
  var sendNote = null, lastUid = null;
  function problemFor(err) {
    if (err && err.status === 401 && !preview) return "Not sent: this phone needs signing in again. Go back to the start screen and enter your code. The interviews stay saved on this phone.";
    return "Not sent: " + ((err && err.message) || "the server refused it.") + " The interviews stay saved on this phone.";
  }
  function refusedText(n) { return (n === 1 ? "1 interview" : n + " interviews") + " couldn't be accepted by the server. Show this message to your supervisor."; }
  function show() {
    refreshQueue();
    if (closedNote && document.body.contains(closedNote)) {
      var left = waitingHere().length;
      closedNote.hidden = !left;
      closedNote.textContent = left === 1 ? "1 interview saved on this phone is still being sent." : left + " interviews saved on this phone are still being sent.";
    }
    if (!sendNote || !document.body.contains(sendNote)) return;
    var m = qc.getMutationCache().getAll().find(function (x) { return x.state.variables && x.state.variables.uid === lastUid; });
    var kind = !m ? "sent" : refusedM(m) ? "problem" : m.state.status === "error" ? "problem" : m.state.isPaused || !navigator.onLine ? "offline" : m.state.failureCount ? "waiting" : "sending";
    sendNote.className = "sendnote " + kind + (kind === "problem" ? " error" : "");
    sendNote.replaceChildren();
    if (kind === "sending") sendNote.append(el("span", { class: "spin", "aria-hidden": "true" }), el("span", { text: "Sending it now…" }));
    else if (kind === "sent") sendNote.append(el("span", { class: "tick", "aria-hidden": "true", text: "✓" }), el("span", { text: "Sent. It's safely with the team." }));
    else if (kind === "offline") sendNote.textContent = "No signal: it will be sent automatically when there is.";
    else if (kind === "waiting") sendNote.textContent = "Couldn't send yet. It's safe on this phone and will keep trying.";
    else sendNote.textContent = refusedM(m) ? refusedText(1) : problemFor(m.state.error);
  }

  // ---------- start ----------
  function boot() {
    setNet();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/s/sw.js").catch(noop);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(noop);
    if (!formId) return screen(el("h1", { text: "Form not found" }), el("p", { class: "muted", text: "Check the link you were given." }));
    var url = "/api/public/form?id=" + encodeURIComponent(formId) + (preview ? "&preview=" + preview : "");
    var key = ["form", formId, preview || 0];
    restore().then(function () {
      var saved = qc.getQueryData(key);
      return qc.fetchQuery({ queryKey: key, queryFn: function () { return getJSON(url); }, staleTime: 0 }).catch(function (err) {
        if (err.status) throw err; // the server answered (e.g. the form is closed): say what it said
        if (saved) return saved; // no signal: the copy on this phone
        return olderCopy(url).then(function (d) { if (!d) throw new Error("This form hasn't been opened on this phone with signal yet. Open it once with signal, then it works offline."); qc.setQueryData(key, d); return d; });
      });
    }).then(function (d) {
      if (d.closed) return closedScreen(d); // remembered from the last time there was signal
      form = d.form; closesAt = d.closesAt || null; privacy = d.privacy || null;
      document.getElementById("form-title").textContent = form.title[form.languages[0]];
      document.title = form.title[form.languages[0]] + " - Subvators";
      lang = load("sv-lang:" + formId) || form.languages[0];
      if (form.languages.indexOf(lang) < 0) lang = form.languages[0];
      state = load(draftKey());
      if (state && state.version !== form.version) {
        // The form was updated mid-interview: send what was answered against the version it was started on.
        var old = state; state = null; store(draftKey());
        if (Object.keys(old.answers || {}).length) { keptOld = true; enqueue(queueItem(old, false, old.answers)).catch(noop); }
      }
      home();
      sendAll();
      countOpen();
    }).catch(function (err) {
      if (err.status === 410) { var info = { closed: true, title: err.data.title, mode: err.data.mode }; qc.setQueryData(key, info); persist().catch(noop); return closedScreen(info); }
      screen(el("h1", { text: "Can't open the form" }), el("p", { class: "muted", text: err.message }), waitingNote());
      sendAll(); show();
    });
  }
  // Counts this phone's first open of the link it came from (once per link), for the team's link
  // figures. Nothing identifying is sent: the phone remembers it has been counted.
  function countOpen() {
    if (preview || form.mode === "interviewer" || signedIn() || !navigator.onLine) return;
    var link = load("sv-link:" + formId) || "";
    var key = "sv-opened:" + formId + ":" + (link || "main");
    if (load(key)) return;
    postJSON("/api/public/open", { form: formId, link: link || null }).then(function () { store(key, 1); }, noop);
  }
  function isClosed() { return !preview && closesAt && Date.parse(closesAt) <= Date.now(); }
  // The form has closed: say so, and keep sending any interviews still saved on this phone.
  var closedNote = null;
  function waitingNote() { return (closedNote = el("p", { class: "note", hidden: "" })); }
  function closedScreen(info) {
    var title = (info && info.title) || (form && form.title[form.languages[0]]);
    var mode = (info && info.mode) || (form && form.mode);
    if (title) { document.getElementById("form-title").textContent = title; document.title = title + " - Subvators"; }
    screen(el("h1", { text: "This survey has closed" }),
      el("p", { class: "muted", text: mode === "interviewer" || (mode === "both" && signedIn()) ? "The team has closed this form, so new interviews can't be started. Check with your supervisor." : "Thank you for your interest." }),
      waitingNote());
    sendAll(); show();
  }
  // A form saved for offline use by the app's previous version (the offline helper kept a copy).
  function olderCopy(url) {
    if (!window.caches) return Promise.resolve(null);
    return caches.match(url).then(function (r) { return r && r.ok ? r.json() : null; }).catch(function () { return null; });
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
    if (!form || !queueBox || !document.body.contains(queueBox)) return;
    var items = waitingHere(), n = items.length, self = !byEnumerator();
    queueBox.querySelector("strong").textContent = String(n);
    queueBox.querySelector("span").textContent = self ? (n === 1 ? "answer waiting to send" : "sets of answers waiting to send") : (n === 1 ? "interview waiting to send" : "interviews waiting to send");
    queueBox.hidden = self && !n;
    var btn = queueBox.querySelector("button");
    var busyNow = navigator.onLine && items.some(function (m) { return m.state.status === "pending" && !m.state.isPaused && !m.state.failureCount; });
    if (busyNow) { btn.replaceChildren(el("span", { class: "spin", "aria-hidden": "true" }), el("span", { text: "Sending…" })); btn.setAttribute("aria-busy", "true"); }
    else { btn.textContent = "Send now"; btn.removeAttribute("aria-busy"); }
    btn.disabled = busyNow || !n || !navigator.onLine;
    // Problems waiting can't fix, said plainly: a refusal (withdrawn code, sign in again) or answers the server rejected.
    var failed = items.find(function (m) { return m.state.status === "error"; });
    var rejected = qc.getMutationCache().getAll().filter(function (m) { return mine(m) && refusedM(m); }).length;
    var msg = failed ? problemFor(failed.state.error) : rejected ? refusedText(rejected) : "";
    queueMsg.hidden = !msg; queueMsg.textContent = msg;
  }

  function home() {
    if (isClosed() && !state) return closedScreen();
    var needCode = form.mode === "interviewer" && !preview && !(load(tokenKey()) || {}).token;
    if (needCode) return signIn();
    var who = load(tokenKey());
    queueBox = el("div", { class: "queue", hidden: byEnumerator() ? null : "" }, [
      el("div", {}, [el("strong", { text: "0" }), el("br"), el("span", { class: "muted", text: "interviews waiting to send" })]),
      el("button", { type: "button", class: "button outline", text: "Send now", on: { click: sendAll } }),
    ]);
    screen(
      preview ? el("p", { class: "note", text: "Test mode: answers are kept apart from real results." }) : null,
      el("h1", { text: tr(form.title) }),
      form.intro ? el("p", { class: "muted", text: tr(form.intro) }) : null,
      privacyNotice(),
      who && who.name ? el("p", { class: "muted", text: "Enumerator: " + who.name }) : null,
      langPicker(),
      firstTime(),
      keptOld ? el("p", { class: "note", text: "The form was updated, so the interview you hadn't finished was saved as incomplete and will be sent with the others." }) : null,
      el("button", { type: "button", class: "button", text: state ? "Continue the interview" : (byEnumerator() ? "Start an interview" : "Start"), on: { click: begin } }),
      state ? el("button", { type: "button", class: "link", text: "Discard it and start again", on: { click: function () { state = null; store(draftKey()); begin(); } } }) : null,
      form.mode === "both" && !preview && !(who && who.token) ? el("button", { type: "button", class: "link", text: "Enumerator? Sign in with your code", on: { click: signIn } }) : null,
      form.mode === "both" && !preview && who && who.token ? el("button", { type: "button", class: "button outline", text: "Let someone answer on their own phone", on: { click: shareWithRespondent } }) : null,
      queueBox,
      (queueMsg = el("p", { class: "error", role: "alert", hidden: "" })),
      iphoneHint(),
      who && who.name ? el("button", { type: "button", class: "link", text: "Not " + who.name + "? Sign out this phone", on: { click: function () { store(tokenKey()); store("sv-mylink:" + formId); home(); } } }) : null
    );
    refreshQueue();
  }

  // Who is responsible for the answers, how long they are kept and whom to contact: one line, with the
  // full notice a tap away. Written by /s/privacy-notice.js from the organisation's settings.
  function privacyNotice() {
    var n = window.SVPrivacyNotice && window.SVPrivacyNotice(privacy, lang);
    if (!n) return null;
    return el("details", { class: "privacy" }, [
      el("summary", {}, [el("span", { text: n.summary + " " }), el("span", { class: "more", text: n.more })]),
    ].concat(n.paragraphs.map(function (t) { return el("p", { text: t }); })));
  }

  // A short "how this works" card the first time this phone opens any form. "Got it" hides it for good.
  function firstTime() {
    if (load("sv-howto")) return null;
    var steps = byEnumerator()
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
    if (!ios || installed || !byEnumerator()) return null;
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
      new T.MutationObserver(qc, { networkMode: "always", mutationFn: function () { return postJSON("/api/public/enumerator", { form: formId, code: input.value }); } }).mutate()
        .then(function (d) { store(tokenKey(), { token: d.token, name: d.name }); home(); sendAll(); })
        .catch(function (x) { reset(); err.textContent = navigator.onLine ? x.message : "Signing in needs signal once. After that the phone works offline."; err.hidden = false; });
    });
    screen(el("h1", { text: tr(form.title) }), el("p", { class: "muted", text: "Enter the code your supervisor gave you. You only need to do this once on this phone." }), f,
      form.mode === "both" ? el("button", { type: "button", class: "link", text: "Back: I'm answering for myself", on: { click: home } }) : null);
  }

  // An enumerator on a form for both shows a QR code of their own link (or sends it), so a respondent can
  // answer on their own phone; those answers count as shared by the enumerator. The link is fetched once
  // with signal and kept on the phone, so the QR also works offline afterwards.
  function shareWithRespondent() {
    var key = "sv-mylink:" + formId, saved = load(key);
    function open(code) {
      window.SVShare.open({ title: "Answer on your own phone", url: location.origin + "/s/" + encodeURIComponent(formId) + "?l=" + code,
        note: "Ask them to point their phone's camera at the code, or send them the link. Their answers count as shared by you.",
        file: formId, label: tr(form.title), shareTitle: tr(form.title) });
    }
    if (saved) return open(saved);
    var say = function (t) { if (queueMsg) { queueMsg.textContent = t; queueMsg.hidden = false; } };
    if (!navigator.onLine) return say("Getting your link needs signal once. After that the QR code works offline.");
    postJSON("/api/public/share-link", { form: formId }, { authorization: "Bearer " + (load(tokenKey()) || {}).token })
      .then(function (d) { store(key, d.code); open(d.code); }, function (err) { say(err.message); });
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
    if (!state && isClosed()) return closedScreen();
    if (!state) {
      state = { uid: uid(), version: form.version, lang: lang, started: new Date().toISOString(), answers: {}, at: 0, by: byEnumerator() ? "enumerator" : "respondent" };
      if (state.by === "respondent") state.link = load("sv-link:" + formId) || null;
      // Where the answers are given: the phone's location if the person allows it (rounded to about 100 m
      // on the server). Without it, the server notes the town from the phone's network instead.
      if (navigator.geolocation) {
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
      // A rating from min to max (0 to 10 on older forms), with the form's own words for the two ends.
      var lo = Number.isInteger(q.min) ? q.min : 0, hi = Number.isInteger(q.max) ? q.max : 10;
      var grid = el("div", { class: "scores", role: "radiogroup", "aria-labelledby": "qtext", style: "--cs:" + (hi - lo + 1 <= 7 ? hi - lo + 1 : 6) + ";--cl:" + (hi - lo + 1 <= 11 ? hi - lo + 1 : Math.ceil((hi - lo + 1) / 2)) });
      for (var n = lo; n <= hi; n++) (function (v) {
        grid.append(el("button", { type: "button", class: "choice", role: "radio", "aria-checked": String(state.answers[q.id] === v), "aria-label": String(v), on: { click: function () { state.answers[q.id] = v; Array.prototype.forEach.call(grid.children, function (b, i) { b.setAttribute("aria-checked", String(i + lo === v)); }); onChange(); } } }, [el("span", { class: "mark" }), el("span", { text: String(v) })]));
      })(n);
      var low = tr(q.lowLabel), high = tr(q.highLabel);
      if (!q.lowLabel && !q.highLabel && lo === 0 && hi === 10) { low = lang === "sw" ? "Hata kidogo" : "Not at all"; high = lang === "sw" ? "Sana kabisa" : "Extremely"; }
      return el("div", {}, [grid, el("div", { class: "ends" }, [el("span", { text: lo + (low ? " " + low : "") }), el("span", { text: hi + (high ? " " + high : "") })])]);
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
    var payload = { uid: st.uid, version: st.version, lang: st.lang, started: st.started, finished: new Date().toISOString(), complete: complete, answers: answers, lat: st.lat, lng: st.lng, link: st.link || null, by: st.by };
    return { uid: st.uid, form: formId, test: Boolean(preview), payload: payload, savedAt: payload.finished };
  }

  function finish(complete) {
    document.getElementById("progress").hidden = true;
    var shown = visible();
    var clean = {};
    shown.forEach(function (q) { if (state.answers[q.id] !== undefined) clean[q.id] = state.answers[q.id]; if (state.answers[q.id + "_other"]) clean[q.id + "_other"] = state.answers[q.id + "_other"]; });
    var item = queueItem(state, complete, clean);
    var enumr = item.payload.by === "enumerator";
    enqueue(item).then(function () {
      lastUid = item.uid;
      state = null; store(draftKey());
      screen(
        el("div", { class: "done-mark", "aria-hidden": "true" }),
        el("h1", { text: enumr ? "Saved on this phone" : "Thank you" }),
        (sendNote = el("p", { class: "sendnote", role: "status", "aria-live": "polite" })),
        el("button", { type: "button", class: "button", text: enumr ? "Start the next interview" : "Done", on: { click: function () { if (enumr) begin(); else home(); } } }),
        el("button", { type: "button", class: "link", text: "Back to the start screen", on: { click: home } })
      );
      show();
    }).catch(function () {
      screen(el("h1", { text: "Couldn't save" }), el("p", { class: "error", text: "This phone wouldn't store the interview. Keep this screen open and contact your supervisor." }));
    });
  }

  boot();
})();
