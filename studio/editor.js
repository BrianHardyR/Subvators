// Studio form editor: draft a form with AI (or start blank), edit questions, add languages, save, test, publish.
(function () {
  "use strict";

  var TYPE_LABELS = { one: "One answer", many: "Several answers", scale: "Scale (ordered, lowest first)", score: "Score 0 to 10", number: "Number", text: "Written answer", consent: "Consent (yes or no)" };
  var ROLE_LABELS = { "": "None", gender: "Gender", age: "Age group", place: "Location", status: "Refugee or host status" };
  var LANGUAGES = [["sw", "Kiswahili"], ["ar", "Arabic"], ["pga", "Juba Arabic"], ["din", "Dinka"], ["nus", "Nuer"], ["bfa", "Bari"], ["keo", "Kakwa"], ["ach", "Acholi"], ["luo", "Dholuo"], ["tur", "Turkana"], ["so", "Somali"], ["am", "Amharic"], ["ti", "Tigrinya"], ["om", "Oromo"], ["rw", "Kinyarwanda"], ["rn", "Kirundi"], ["lg", "Luganda"], ["fr", "French"]];
  var hasOptions = function (q) { return q.type === "one" || q.type === "many" || q.type === "scale"; };

  var root, onClose, onSaved;
  var st = null; // { def, version, status, notes, lang, dirty, problems }

  // ---------- helpers ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === "text") n.textContent = v;
      else if (k === "html") n.innerHTML = v; // fixed icon markup only, never user text
      else if (k === "on") Object.keys(v).forEach(function (ev) { n.addEventListener(ev, v[ev]); });
      else if (k === "value") n.value = v == null ? "" : v;
      else if (k === "checked" || k === "disabled" || k === "selected") n[k] = Boolean(v);
      else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c) n.append(c); });
    return n;
  }
  var uid = 0;
  function field(label, input, hint) {
    var id = "ed-" + (++uid);
    input.id = id;
    return el("div", { class: "field" }, [el("label", { for: id, text: label }), hint ? el("p", { class: "hint", text: hint }) : null, input]);
  }
  // Through the shared data layer (studio/data.js). AI requests change nothing stored, so they leave the cache alone.
  function api(path, body) {
    if (!body) return window.SVData.get(path, { fresh: true });
    return window.SVData.send(path, body, { invalidate: !/^\/api\/ai\//.test(path) });
  }
  function slug(s, fallback) {
    var out = String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
    if (/^\d/.test(out)) out = ("o_" + out).slice(0, 40);
    return out || fallback;
  }
  function unique(base, taken) { var id = base, n = 2; while (taken.indexOf(id) >= 0) id = (base + "_" + n++).slice(0, 40); return id; }
  function main() { return st.def.languages[0]; }
  function langName(code) {
    if (st && st.def.languageNames && st.def.languageNames[code]) return st.def.languageNames[code];
    if (code === "en") return "English";
    var hit = LANGUAGES.find(function (l) { return l[0] === code; });
    return hit ? hit[1] : code;
  }
  function changed() { st.dirty = true; status(""); }
  function status(text, kind) {
    var s = root.querySelector("#ed-status");
    if (s) { s.textContent = text; s.className = "ed-status" + (kind ? " " + kind : ""); }
  }
  function busy(button, on, label) { window.SVBusy.button(button, on, label); }

  // A text input bound to one language of a translated text ({en: "...", sw: "..."}).
  function textInput(obj, key, opts) {
    opts = opts || {};
    var lang = st.lang;
    if (!obj[key] && opts.create && !opts.optional) obj[key] = {};
    var t = obj[key] || {};
    var input = el(opts.multiline ? "textarea" : "input", opts.multiline ? { rows: opts.rows || 2 } : { type: "text" });
    input.value = t[lang] || "";
    if (lang !== main()) input.setAttribute("dir", lang === "ar" ? "rtl" : "auto");
    input.addEventListener("input", function () {
      if (!obj[key]) obj[key] = {};
      if (input.value.trim()) obj[key][lang] = input.value; else delete obj[key][lang];
      if (opts.optional && !Object.keys(obj[key]).length) delete obj[key];
      changed();
    });
    if (opts.onBlur) input.addEventListener("blur", opts.onBlur);
    if (lang !== main()) {
      return el("div", { class: "pair" }, [el("p", { class: "source", text: (t[main()] || "(no " + langName(main()) + " text)") }), input]);
    }
    return input;
  }

  // ---------- screens ----------
  function startScreen() {
    var id = el("input", { type: "text", autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "e.g. ref-fmkk-2027" });
    var mode = el("select", {}, [el("option", { value: "interviewer", text: "Interviewer-led (enumerators with codes)" }), el("option", { value: "self", text: "Self-completed (anyone with the link)" })]);
    var brief = el("textarea", { rows: 8, placeholder: "Describe the survey, or paste the questionnaire text here." });
    var pdf = el("input", { type: "file", accept: "application/pdf" });
    var err = el("p", { class: "error", role: "alert", hidden: "" });
    var draft = el("button", { type: "button", class: "button", text: "Draft the form with AI" });
    var blank = el("button", { type: "button", class: "button outline", text: "Start blank" });
    function idOk() {
      var v = id.value.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(v)) { err.textContent = "Give the form a short id: 3 to 64 lowercase letters, numbers or hyphens. It becomes the link, /s/" + (v || "your-id") + "."; err.hidden = false; return null; }
      return v;
    }
    draft.addEventListener("click", async function () {
      err.hidden = true;
      var v = idOk(); if (!v) return;
      var file = pdf.files[0];
      if (!brief.value.trim() && !file) { err.textContent = "Describe the survey, paste the questionnaire, or attach a PDF."; err.hidden = false; return; }
      if (file && file.size > 3 * 1024 * 1024) { err.textContent = "That PDF is over 3 MB. Paste the questionnaire text instead."; err.hidden = false; return; }
      busy(draft, true, "Drafting… this takes about a minute");
      try {
        var data = file ? await readBase64(file) : null;
        var r = await api("/api/ai/draft", { id: v, mode: mode.value, brief: brief.value, pdf: data });
        st = { def: r.definition, version: null, status: "new", notes: normNotes(r.notes), lang: r.definition.languages[0], dirty: true, problems: { errors: r.errors, warnings: r.warnings } };
        render();
        status("Draft ready. Read the AI comments beside the questions, edit anything, then save.", "ok");
      } catch (e) { err.textContent = e.message; err.hidden = false; }
      busy(draft, false);
    });
    blank.addEventListener("click", function () {
      err.hidden = true;
      var v = idOk(); if (!v) return;
      var def = { id: v, mode: mode.value, languages: ["en"], title: { en: "" }, questions: [] };
      if (mode.value === "interviewer") def.questions.push({ id: "consent", type: "consent", text: { en: "Do you agree to take part in this interview?" }, required: true, endIf: ["no"] });
      st = { def: def, version: null, status: "new", notes: [], lang: "en", dirty: true, problems: null };
      render();
    });
    root.textContent = "";
    root.append(
      el("h1", { text: "New form" }),
      el("section", { class: "panel" }, [
        field("Link name", id, "Short and can't be changed later. It becomes the end of the form's web address."),
        field("Who fills it in", mode),
        field("What is the survey?", brief, "A short description, or the full questionnaire pasted in. AI keeps existing questions and flags problems rather than rewriting them."),
        field("Or attach the questionnaire as a PDF", pdf),
        err,
        el("div", { class: "row" }, [draft, blank]),
      ])
    );
    id.focus();
    if (window.SVGuide) window.SVGuide.run("new-form", [
      { target: id.parentNode, title: "Name the link", text: "A short name like “radio-listeners-2027”. It becomes the end of the form's web address, so it can't be changed later." },
      { target: mode.parentNode, title: "Who fills it in", text: "Interviewer-led forms are read out by enumerators who sign in with a code. Self-completed forms are filled in by people on their own phones." },
      { target: brief.parentNode, title: "Let AI do the first draft", text: "Describe the survey or paste your questionnaire. AI drafts the questions and leaves short comments where it made a choice. You check and edit everything before anyone sees it." },
      { target: blank, title: "Or start blank", text: "Prefer to write it yourself? Start blank and add questions one by one." },
    ], { label: "New form guide" });
  }

  function readBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(",")[1]); };
      r.onerror = function () { reject(new Error("Couldn't read that file.")); };
      r.readAsDataURL(file);
    });
  }

  function render() {
    var def = st.def;
    root.textContent = "";
    var editingOther = st.lang !== main();

    // Header and status
    root.append(
      el("h1", { text: (def.title && def.title[main()]) || def.id }),
      el("p", { class: "lead", text: location.host + "/s/" + def.id + (st.version ? " · version " + st.version + (st.status === "published" ? " (live; saving makes a new draft version)" : " (draft)") : " · not saved yet") })
    );

    // AI comments: a short summary here; the comments sit beside their questions.
    var bar0 = commentsBar();
    if (bar0) root.append(bar0);

    // Languages
    root.append(languagesPanel());

    // Form details
    var details = el("section", { class: "panel" }, [el("h2", { text: editingOther ? "Form details in " + langName(st.lang) : "Form details" })]);
    details.append(field("Title", textInput(def, "title", { create: true })));
    details.append(field("Introduction (optional)", textInput(def, "intro", { multiline: true, optional: true, create: true })));
    if (!editingOther) {
      var mode = el("select", { on: { change: function () { def.mode = mode.value; changed(); } } }, [el("option", { value: "interviewer", text: "Interviewer-led" }), el("option", { value: "self", text: "Self-completed" })]);
      mode.value = def.mode;
      details.append(field("Who fills it in", mode));
    }
    root.append(withComments(details, null));

    // Questions
    var qs = el("section", { class: "questions" }, [el("h2", { text: def.questions.length + " questions" })]);
    def.questions.forEach(function (q, i) { qs.append(withComments(questionCard(q, i), q.id)); });
    root.append(qs);
    if (!editingOther) root.append(addPanel());

    // Problems from the last save
    if (st.problems && (st.problems.errors.length || st.problems.warnings.length)) {
      var p = el("section", { class: "panel problems" }, [el("h2", { text: "To check" })]);
      if (st.problems.errors.length) p.append(el("p", { class: "label", text: "Must fix before saving" }), el("ul", {}, st.problems.errors.map(function (m) { return el("li", { class: "error", text: m }); })));
      if (st.problems.warnings.length) p.append(el("p", { class: "label", text: "Check before publishing" }), el("ul", {}, st.problems.warnings.map(function (m) { return el("li", { text: m }); })));
      root.append(p);
    }

    // Action bar
    var save = el("button", { type: "button", class: "button", text: "Save draft", on: { click: function () { saveDraft(save); } } });
    var bar = el("div", { class: "bar" }, [save]);
    if (st.version && !st.dirty) {
      // On narrow phones the bar shows the short labels ("Test", "Publish v2") so it stays one line.
      bar.append(el("a", { class: "button outline", href: "/s/" + encodeURIComponent(def.id) + "?preview=" + st.version, target: "_blank", rel: "noopener", "aria-label": "Test on this phone" }, [el("span", {}, [document.createTextNode("Test"), el("span", { class: "long", text: " on this phone" })])]));
      if (st.status !== "published") bar.append(el("button", { type: "button", class: "button outline", "aria-label": "Publish version " + st.version, on: { click: function (e) { publish(e.currentTarget, false); } } }, [el("span", {}, [document.createTextNode("Publish "), el("span", { class: "long", text: "version " }), el("span", { class: "short", text: "v" }), document.createTextNode(String(st.version))])]));
    }
    bar.append(el("p", { id: "ed-status", class: "ed-status", role: "status" }));
    setTimeout(editorGuide, 0);
    root.append(bar);
  }

  function languagesPanel() {
    var def = st.def;
    var panel = el("section", { class: "panel" }, [el("h2", { text: "Languages" })]);
    var chips = el("div", { class: "chips", role: "radiogroup", "aria-label": "Language you are editing" });
    def.languages.forEach(function (l, i) {
      var unchecked = (def.needsCheck || []).indexOf(l) >= 0;
      chips.append(el("button", { type: "button", class: "chip", role: "radio", "aria-checked": String(st.lang === l), on: { click: function () { st.lang = l; render(); } } }, [
        el("span", { text: langName(l) + (i === 0 ? " (main)" : "") }),
        unchecked ? el("small", { text: "needs check" }) : null,
      ]));
    });
    panel.append(el("p", { class: "hint", text: "Choose a language to edit its texts." }), chips);

    if (st.lang !== main()) {
      var l = st.lang;
      var acts = el("div", { class: "row" });
      if ((def.needsCheck || []).indexOf(l) >= 0) {
        panel.append(el("p", { class: "note", text: "These " + langName(l) + " texts were drafted by AI. A fluent speaker should read every one and correct it, then mark the language as checked. The form can't be published until then, unless you override." }));
        acts.append(el("button", { type: "button", class: "button", text: "Mark " + langName(l) + " as checked", on: { click: function () { def.needsCheck = def.needsCheck.filter(function (x) { return x !== l; }); if (!def.needsCheck.length) delete def.needsCheck; changed(); render(); } } }));
      }
      acts.append(el("button", { type: "button", class: "link", text: "Remove " + langName(l), on: { click: function () {
        window.SVDialog.confirm({ title: "Remove " + langName(l) + "?", body: "All the " + langName(l) + " texts in this form are removed. The other languages stay.", ok: "Remove " + langName(l), danger: true }).then(function (yes) {
          if (!yes) return;
          removeLanguage(l); st.lang = main(); changed(); render();
        });
      } } }));
      panel.append(acts);
      return panel;
    }

    var pick = el("select", {}, [el("option", { value: "", text: "Add a language…" })].concat(LANGUAGES.filter(function (x) { return def.languages.indexOf(x[0]) < 0; }).map(function (x) { return el("option", { value: x[0], text: x[1] }); })).concat([el("option", { value: "other", text: "Another language…" })]));
    var err = el("p", { class: "error", role: "alert", hidden: "" });
    var go = el("button", { type: "button", class: "button outline", text: "Draft translation with AI" });
    go.addEventListener("click", async function () {
      err.hidden = true;
      var code = pick.value, name = langName(code);
      if (!code) return;
      if (code === "other") {
        var typed = await window.SVDialog.prompt({ title: "Another language", body: "Which language should the AI draft?", fields: [{ label: "Language name", placeholder: "e.g. Lugbara" }, { label: "Language code", placeholder: "e.g. lgg", hint: "2 or 3 letters (ISO 639). Look it up if unsure." }], ok: "Draft translation" });
        if (!typed) return;
        code = typed[1].toLowerCase();
        if (!/^[a-z]{2,3}$/.test(code)) { err.textContent = "The language code should be 2 or 3 letters, like 'lgg'."; err.hidden = false; return; }
        name = typed[0] || code;
      }
      busy(go, true, "Translating… about a minute");
      try {
        var r = await api("/api/ai/translate", { definition: def, language: code, languageName: name });
        r.definition.languageNames = Object.assign({}, def.languageNames || {}, r.definition.languageNames || {});
        r.definition.languageNames[code] = name;
        st.def = r.definition; st.lang = code; changed(); render();
        status(r.missing ? r.missing + " texts weren't translated; fill them in by hand." : langName(code) + " drafted. Check every text below.", r.missing ? "bad" : "ok");
      } catch (e) { err.textContent = e.message; err.hidden = false; busy(go, false); }
    });
    panel.append(el("div", { class: "row" }, [pick, go]), err);
    return panel;
  }

  function removeLanguage(l) {
    var def = st.def;
    function strip(t) { if (t) delete t[l]; }
    def.languages = def.languages.filter(function (x) { return x !== l; });
    if (def.needsCheck) { def.needsCheck = def.needsCheck.filter(function (x) { return x !== l; }); if (!def.needsCheck.length) delete def.needsCheck; }
    if (def.languageNames) delete def.languageNames[l];
    strip(def.title); strip(def.intro);
    def.questions.forEach(function (q) { strip(q.text); strip(q.note); (q.options || []).forEach(function (o) { strip(o.label); }); });
  }

  function answersOf(q) {
    if (q.type === "consent") return [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }];
    return (q.options || []).map(function (o) { return { id: o.id, label: (o.label && o.label[main()]) || o.id }; });
  }

  // ---------- AI comments, shown like comments in a document's margin ----------
  var showResolved = false, noteSeq = 0;
  var COMMENT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5h14v10H10l-5 4z"/></svg>';
  function normNotes(list) {
    return (list || []).map(function (n) {
      if (typeof n === "string") { var m = /^([a-z0-9_]+):\s*(.*)$/i.exec(n); n = m ? { question: m[1], text: m[2] } : { question: null, text: n }; }
      return { key: "n" + (++noteSeq), question: n.question || null, text: String(n.text || ""), resolved: false };
    }).filter(function (n) { return n.text; });
  }
  function noteTarget(n) { return n.question && st.def.questions.some(function (q) { return q.id === n.question; }) ? n.question : null; }
  function commentsBar() {
    var notes = st.notes || [];
    if (!notes.length) return null;
    var open = notes.filter(function (n) { return !n.resolved; }).length, done = notes.length - open;
    var kids = [el("span", { class: "cav", html: COMMENT_ICON }),
      el("span", { class: "ctxt", text: open ? "AI left " + open + " comment" + (open === 1 ? "" : "s") + " on this draft, beside the questions they're about." : "All AI comments resolved." })];
    if (open) kids.push(el("button", { type: "button", class: "link", text: "Go to the first", on: { click: function () { var c = root.querySelector(".crow.has"); if (c) { c.classList.add("open"); c.scrollIntoView({ block: "center", behavior: "smooth" }); } } } }));
    if (done) kids.push(el("button", { type: "button", class: "link", text: (showResolved ? "Hide" : "Show") + " resolved (" + done + ")", on: { click: function () { showResolved = !showResolved; render(); } } }));
    if (open > 1) kids.push(el("button", { type: "button", class: "link", text: "Resolve all", on: { click: function () { notes.forEach(function (n) { n.resolved = true; }); render(); } } }));
    return el("div", { class: "cbar", role: "status" }, kids);
  }
  function withComments(node, qid) {
    var list = (st.notes || []).filter(function (n) { return noteTarget(n) === qid && (showResolved || !n.resolved); });
    var row = el("div", { class: "crow" + (list.some(function (n) { return !n.resolved; }) ? " has" : "") }, [node]);
    if (!list.length) return row;
    var first = list.find(function (n) { return !n.resolved; }) || list[0];
    var strip = el("button", { type: "button", class: "cstrip", "aria-expanded": "false" }, [
      el("span", { class: "cav", html: COMMENT_ICON }),
      el("span", { class: "t", text: first.text }),
      el("span", { class: "n", text: list.length > 1 ? "+" + (list.length - 1) : "" }),
    ]);
    var stripText = strip.querySelector(".t"), stripN = strip.querySelector(".n");
    strip.addEventListener("click", function () {
      var o = row.classList.toggle("open");
      strip.setAttribute("aria-expanded", String(o));
      // Open: the cards below show the full text, so the strip becomes a short "hide" line.
      stripText.textContent = o ? "Hide " + (list.length > 1 ? list.length + " comments" : "comment") : first.text;
      stripN.textContent = o || list.length < 2 ? "" : "+" + (list.length - 1);
    });
    var aside = el("aside", { class: "comments", "aria-label": "AI comments" + (qid ? " on " + qid : " on the form") });
    list.forEach(function (n) { aside.append(commentCard(n, row)); });
    row.append(strip, aside);
    return row;
  }
  function commentCard(n, row) {
    var long = n.text.length > 140;
    var text = el("p", { class: "ctext" + (long ? " clamp" : ""), text: n.text });
    var acts = el("div", { class: "cacts" });
    if (long) acts.append(el("button", { type: "button", class: "link", text: "More", on: { click: function () { var c = text.classList.toggle("clamp"); this.textContent = c ? "More" : "Less"; } } }));
    acts.append(el("button", { type: "button", class: "link", text: n.resolved ? "Reopen" : "Resolve", "aria-label": (n.resolved ? "Reopen" : "Resolve") + " comment: " + n.text.slice(0, 60), on: { click: function () { n.resolved = !n.resolved; render(); } } }));
    var card = el("div", { class: "ccard" + (n.resolved ? " resolved" : "") }, [
      el("div", { class: "chead" }, [el("span", { class: "cav", html: COMMENT_ICON }), el("strong", { text: "AI review" }), n.resolved ? el("span", { class: "cstate", text: "Resolved" }) : null]),
      text, acts,
    ]);
    card.addEventListener("mouseenter", function () { row.classList.add("focus"); });
    card.addEventListener("mouseleave", function () { row.classList.remove("focus"); });
    return card;
  }

  function roleChoices(q) {
    var out = Object.keys(ROLE_LABELS).map(function (k) { return [k, ROLE_LABELS[k]]; });
    var seen = {};
    st.def.questions.forEach(function (x, n) {
      if (!x.role || ROLE_LABELS[x.role] !== undefined || seen[x.role]) return;
      seen[x.role] = true;
      var owner = st.def.questions.find(function (y) { return y.id === x.role; }) || x;
      var text = (owner.text && owner.text[main()]) || x.role;
      out.push([x.role, (text.length > 40 ? text.slice(0, 38) + "…" : text) + " (Q" + (st.def.questions.indexOf(owner) + 1) + ")"]);
    });
    if (!seen[q.id] && ROLE_LABELS[q.id] === undefined) out.push(["__self", "＋ Make this question a respondent detail"]);
    return out;
  }

  function questionCard(q, i) {
    var def = st.def;
    var editingOther = st.lang !== main();
    var card = el("article", { class: "qcard" });
    var head = el("div", { class: "qhead" }, [el("strong", { text: "Q" + (i + 1) }), el("span", { class: "qid", text: q.id + " · " + TYPE_LABELS[q.type] })]);
    if (!editingOther) {
      var tools = el("div", { class: "qtools" }, [
        el("button", { type: "button", class: "link", text: "Up", "aria-label": "Move question " + (i + 1) + " up", disabled: i === 0, on: { click: function () { move(i, -1); } } }),
        el("button", { type: "button", class: "link", text: "Down", "aria-label": "Move question " + (i + 1) + " down", disabled: i === def.questions.length - 1, on: { click: function () { move(i, 1); } } }),
        el("button", { type: "button", class: "link danger", text: "Delete", "aria-label": "Delete question " + (i + 1), on: { click: function () {
          var users = def.questions.filter(function (x) { return x.showIf && Object.keys(x.showIf)[0] === q.id; });
          window.SVDialog.confirm({ title: "Delete question " + (i + 1) + "?", body: ((q.text || {})[main()] ? "“" + q.text[main()] + "”\n\n" : "") + (users.length ? users.length + (users.length === 1 ? " later question is" : " later questions are") + " only shown based on this one; that condition will be removed." : "You can't undo this, other than by not saving."), ok: "Delete question", danger: true }).then(function (yes) {
            if (!yes) return;
            users.forEach(function (x) { delete x.showIf; });
            def.questions.splice(i, 1); changed(); render();
          });
        } } }),
      ]);
      head.append(tools);
    }
    card.append(head);
    card.append(field("Question", textInput(q, "text", { multiline: true, create: true })));

    if (editingOther) {
      if (q.note) card.append(field("Note for the enumerator", textInput(q, "note", { optional: true })));
      (q.options || []).forEach(function (o, j) { card.append(field("Answer " + (j + 1), textInput(o, "label", { create: true }))); });
      return card;
    }

    var type = el("select", {}, Object.keys(TYPE_LABELS).map(function (t) { return el("option", { value: t, text: TYPE_LABELS[t] }); }));
    type.value = q.type;
    type.addEventListener("change", function () {
      q.type = type.value;
      if (hasOptions(q)) { if (!q.options || q.options.length < 2) q.options = (q.options || []).concat([{ id: "o1", label: {} }, { id: "o2", label: {} }]).slice(0, Math.max(2, (q.options || []).length)); }
      else delete q.options;
      if (q.type !== "one" && q.type !== "many") delete q.other;
      if (q.type !== "number") { delete q.min; delete q.max; }
      if (!hasOptions(q) && q.type !== "consent") delete q.endIf;
      if (q.type === "consent") q.endIf = ["no"];
      changed(); render();
    });
    var row = el("div", { class: "grid2" }, [field("Type of answer", type)]);
    // The choices come from the form: the four built-in details, plus any question in this form that
    // was made a respondent detail of its own (its role is its own short name).
    var role = el("select", {}, roleChoices(q).map(function (r) { return el("option", { value: r[0], text: r[1] }); }));
    role.value = q.role || "";
    role.addEventListener("change", function () {
      if (role.value === "__self") q.role = q.id; else if (role.value) q.role = role.value; else delete q.role;
      changed(); render();
    });
    row.append(field("Standard respondent detail", role));
    card.append(row);

    if (hasOptions(q)) {
      var opts = el("div", { class: "options" }, [el("p", { class: "label", text: q.type === "scale" ? "Answers, lowest first" : "Answers" })]);
      q.options.forEach(function (o, j) {
        var input = textInput(o, "label", { create: true, onBlur: function () {
          if (/^o\d+$/.test(o.id) && o.label[main()]) {
            var old = o.id;
            o.id = unique(slug(o.label[main()], old), q.options.filter(function (x) { return x !== o; }).map(function (x) { return x.id; }));
            renameAnswer(q, old, o.id);
          }
        } });
        input.setAttribute("aria-label", "Answer " + (j + 1));
        opts.append(el("div", { class: "optrow" }, [input, el("button", { type: "button", class: "link danger", text: "Remove", "aria-label": "Remove answer " + (j + 1), disabled: q.options.length <= 2, on: { click: function () { q.options.splice(j, 1); renameAnswer(q, o.id, null); changed(); render(); } } })]));
      });
      opts.append(el("button", { type: "button", class: "link", text: "Add an answer", on: { click: function () {
        var taken = q.options.map(function (x) { return x.id; }), n = q.options.length + 1;
        while (taken.indexOf("o" + n) >= 0) n++;
        q.options.push({ id: "o" + n, label: {} }); changed(); render();
        var inputs = root.querySelectorAll(".qcard")[i].querySelectorAll(".optrow input"); inputs[inputs.length - 1].focus();
      } } }));
      card.append(opts);
    }

    var checks = el("div", { class: "checksrow" });
    checks.append(checkbox("Required", Boolean(q.required), function (on) { if (on) q.required = true; else delete q.required; }));
    if (q.type === "one" || q.type === "many") checks.append(checkbox("Add “Other, please specify”", Boolean(q.other), function (on) { if (on) q.other = true; else delete q.other; }));
    card.append(checks);

    if (q.type === "number") {
      var min = el("input", { type: "number", value: q.min, on: { input: function () { if (min.value === "") delete q.min; else q.min = Number(min.value); changed(); } } });
      var max = el("input", { type: "number", value: q.max, on: { input: function () { if (max.value === "") delete q.max; else q.max = Number(max.value); changed(); } } });
      card.append(el("div", { class: "grid2" }, [field("Lowest allowed", min), field("Highest allowed", max)]));
    }

    var more = el("details", { class: "more" }, [el("summary", { text: "More: note, when to show it, short name" })]);
    more.append(field("Note for the enumerator (optional)", textInput(q, "note", { optional: true, create: true })));
    more.append(showIfField(q, i));
    if (q.type === "consent" || q.type === "one" || q.type === "scale") {
      var ends = el("div", { class: "checksrow" }, [el("p", { class: "label", text: "End the interview if the answer is" })]);
      answersOf(q).forEach(function (a) {
        ends.append(checkbox(a.label, (q.endIf || []).indexOf(a.id) >= 0, function (on) {
          var list = (q.endIf || []).filter(function (x) { return x !== a.id; });
          if (on) list.push(a.id);
          if (list.length) q.endIf = list; else delete q.endIf;
        }));
      });
      more.append(ends);
    }
    var qid = el("input", { type: "text", value: q.id, autocapitalize: "none", spellcheck: "false" });
    qid.addEventListener("change", function () {
      var next = unique(slug(qid.value, q.id), def.questions.filter(function (x) { return x !== q; }).map(function (x) { return x.id; }));
      def.questions.forEach(function (x) { if (x.showIf && x.showIf[q.id]) { x.showIf = { [next]: x.showIf[q.id] }; } if (x.role === q.id) x.role = next; });
      (st.notes || []).forEach(function (n) { if (n.question === q.id) n.question = next; });
      q.id = next; changed(); render();
    });
    more.append(field("Short name", qid, "Labels this question in results and downloads, for example “age_group”. Change it before answers come in."));
    if (q.showIf || q.note || q.endIf) more.open = q.type !== "consent";
    card.append(more);
    return card;
  }

  function checkbox(label, on, set) {
    var box = el("input", { type: "checkbox", checked: on });
    box.addEventListener("change", function () { set(box.checked); changed(); });
    return el("label", { class: "check" }, [box, el("span", { text: label })]);
  }

  function renameAnswer(q, from, to) {
    st.def.questions.forEach(function (x) {
      if (x.showIf && x.showIf[q.id]) {
        var list = [].concat(x.showIf[q.id]).map(function (a) { return a === from ? to : a; }).filter(Boolean);
        if (list.length) x.showIf[q.id] = list; else delete x.showIf;
      }
    });
    if (q.endIf) { q.endIf = q.endIf.map(function (a) { return a === from ? to : a; }).filter(Boolean); if (!q.endIf.length) delete q.endIf; }
  }

  function showIfField(q, i) {
    var earlier = st.def.questions.slice(0, i).filter(function (x) { return hasOptions(x) || x.type === "consent"; });
    var wrap = el("div", { class: "field" }, [el("p", { class: "label", text: "Only show this question if" })]);
    var current = q.showIf ? Object.keys(q.showIf)[0] : "";
    var pick = el("select", { "aria-label": "Only show this question if" }, [el("option", { value: "", text: "Always show it" })].concat(earlier.map(function (x) {
      return el("option", { value: x.id, text: x.id + ": " + ((x.text && x.text[main()]) || "").slice(0, 60) });
    })));
    pick.value = current;
    pick.addEventListener("change", function () { if (pick.value) q.showIf = { [pick.value]: [] }; else delete q.showIf; changed(); render(); });
    wrap.append(pick);
    var target = st.def.questions.find(function (x) { return x.id === current; });
    if (target) {
      var answers = [].concat(q.showIf[current]);
      var box = el("div", { class: "checksrow" }, [el("p", { class: "hint", text: "…the answer to " + current + " is any of:" })]);
      answersOf(target).forEach(function (a) {
        box.append(checkbox(a.label, answers.indexOf(a.id) >= 0, function (on) {
          var list = [].concat(q.showIf[current]).filter(function (x) { return x !== a.id; });
          if (on) list.push(a.id);
          q.showIf[current] = list;
        }));
      });
      wrap.append(box);
    }
    return wrap;
  }

  function move(i, by) {
    var qs = st.def.questions, q = qs[i], j = i + by;
    // Keep "only show if" valid: a question can't move above the one it depends on, or below one that depends on it.
    var dep = q.showIf && Object.keys(q.showIf)[0];
    if (by < 0 && qs[j].id === dep) return status("Q" + (i + 1) + " depends on the question above it, so it can't move above it.", "bad");
    if (by > 0 && qs[j].showIf && Object.keys(qs[j].showIf)[0] === q.id) return status("The question below depends on this one, so it can't move below it.", "bad");
    qs.splice(i, 1); qs.splice(j, 0, q); changed(); render();
  }

  function addPanel() {
    var def = st.def;
    var ask = el("input", { type: "text", placeholder: "e.g. how they would rate the call-in shows" });
    var err = el("p", { class: "error", role: "alert", hidden: "" });
    var ai = el("button", { type: "button", class: "button outline", text: "Draft it with AI" });
    ai.addEventListener("click", async function () {
      err.hidden = true;
      if (!ask.value.trim()) { err.textContent = "Say what the question should be about."; err.hidden = false; return; }
      busy(ai, true, "Drafting…");
      try {
        var r = await api("/api/ai/question", { definition: def, ask: ask.value });
        def.questions.push(r.question);
        if (r.note) st.notes = (st.notes || []).concat(normNotes([{ question: r.question.id, text: r.note }]));
        changed(); render();
        var cards = root.querySelectorAll(".qcard"); cards[cards.length - 1].scrollIntoView({ block: "center" });
        status("Question added at the end. Check it and move it where it belongs.", "ok");
      } catch (e) { err.textContent = e.message; err.hidden = false; busy(ai, false); }
    });
    var blank = el("button", { type: "button", class: "link", text: "Add a blank question", on: { click: function () {
      var n = def.questions.length + 1, taken = def.questions.map(function (x) { return x.id; });
      while (taken.indexOf("q" + n) >= 0) n++;
      def.questions.push({ id: "q" + n, type: "one", text: {}, required: true, options: [{ id: "o1", label: {} }, { id: "o2", label: {} }] });
      changed(); render();
      var cards = root.querySelectorAll(".qcard"); cards[cards.length - 1].querySelector("textarea").focus();
    } } });
    return el("section", { class: "panel addq" }, [el("h2", { text: "Add a question" }), field("Add a question about…", ask), err, el("div", { class: "row" }, [ai, blank])]);
  }

  // ---------- saving and publishing ----------
  async function saveDraft(button) {
    busy(button, true, "Saving…");
    try {
      var r = await api("/api/forms", { definition: st.def });
      var first = !st.version;
      st.version = r.version; st.status = "draft"; st.dirty = false;
      if (onSaved) onSaved(st.def.id, first);
      st.problems = { errors: [], warnings: r.warnings || [] };
      render();
      status("Saved as version " + r.version + ". Test it on a phone before publishing.", "ok");
    } catch (e) {
      busy(button, false);
      if (e.data && e.data.errors) { st.problems = { errors: e.data.errors, warnings: e.data.warnings || [] }; render(); status("Not saved: fix the problems listed above the save button.", "bad"); }
      else status(e.message, "bad");
    }
  }

  async function publish(button, override) {
    busy(button, true, "Publishing…");
    try {
      await api("/api/forms/publish", { id: st.def.id, version: st.version, override: override });
      st.status = "published"; render();
      if (onSaved) onSaved(st.def.id, false); // so the form's page shows it live (and its Enumerators panel) straight away
      status("Published. The form is live at " + location.host + "/s/" + st.def.id + ".", "ok");
    } catch (e) {
      busy(button, false);
      if (e.status === 409 && !override) {
        if (await window.SVDialog.confirm({ title: "Publish with these warnings?", body: e.message, list: e.data.warnings || [], ok: "Publish anyway" })) return publish(button, true);
        st.problems = { errors: [], warnings: e.data.warnings || [] }; render();
      } else status(e.message, "bad");
    }
  }

  function close() {
    if (st && st.dirty) {
      window.SVDialog.confirm({ title: "Leave without saving?", body: "Your changes to this form haven't been saved. If you leave now, they're lost.", ok: "Leave without saving", cancel: "Keep editing", danger: true }).then(function (yes) { if (yes) { st.dirty = false; close(); } });
      return;
    }
    var id = st && st.version ? st.def.id : null;
    st = null;
    onClose(id);
  }
  window.addEventListener("beforeunload", function (e) { if (st && st.dirty) { e.preventDefault(); e.returnValue = ""; } });

  function editorGuide() {
    if (!window.SVGuide || !root || !root.isConnected || root.closest("[hidden]")) return;
    window.SVGuide.run("editor", [
      { target: function () { return root.querySelector(".cbar"); }, title: "AI comments", text: "Where AI made a choice or spotted a problem, it leaves a short comment beside that question. Resolve each one once you've read it." },
      { target: function () { return root.querySelector(".questions .qcard"); }, title: "Questions", text: "Change the wording, answer options and whether a question is required. Use the arrows to reorder. Under “More” you can show a question only to people it applies to." },
      { target: function () { return root.querySelector(".addq"); }, title: "Add a question", text: "Pick a type, or describe the question in a few words and let AI write it." },
      { target: function () { return root.querySelector(".bar"); }, title: "Save, test, publish", text: "Save your work as a draft, try it on your own phone, then publish when it's ready. Changing a live form saves a new version, so answers already collected stay matched to the questions people saw." },
    ], { label: "Editor guide" });
  }

  window.SVEditor = {
    init: function (el_, hooks) { root = el_; onClose = hooks.close; onSaved = hooks.saved; },
    dirty: function () { return Boolean(st && st.dirty); },
    back: function () { close(); },
    reset: function () { st = null; if (root) root.textContent = ""; },
    create: function () { st = null; startScreen(); },
    open: async function (id) {
      window.SVBusy.skeleton(root, "editor", 1, "Opening the form…");
      try {
        var r = await api("/api/forms/get?id=" + encodeURIComponent(id));
        st = { def: r.definition, version: r.version, status: r.status, notes: [], lang: r.definition.languages[0], dirty: false, problems: { errors: r.errors || [], warnings: r.warnings || [] } };
        render();
      } catch (e) { root.textContent = e.message; }
    },
  };
})();
