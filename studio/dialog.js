// Our own confirm / prompt / alert, as modals in the page's style (never the browser's window dialogs).
// Each returns a promise:
//   SVDialog.confirm({ title, body, list, ok, danger })        -> true, or false if cancelled
//   SVDialog.prompt({ title, body, fields: [{ label, value, placeholder, hint }], ok, match, danger })
//                                                              -> array of the typed values, or null
//                                                                 (match: the first field must equal it before OK works)
//   SVDialog.alert({ title, body })                            -> resolves when closed
// body is a string (blank lines start new paragraphs) or an array of paragraphs; list is bullet points
// after it, and note a smaller line after the list.
(function () {
  "use strict";
  var seq = 0;

  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function paras(body) {
    if (!body) return [];
    return (Array.isArray(body) ? body : String(body).split(/\n\s*\n/)).filter(Boolean);
  }

  function open(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var id = "svd" + (++seq);
      var d = make("dialog", "svdialog" + (o.danger ? " danger" : ""));
      d.setAttribute("aria-labelledby", id + "-t");
      var form = make("form"); form.method = "dialog"; form.noValidate = true;
      var title = make("h2", null, o.title || "Are you sure?"); title.id = id + "-t";
      form.append(title);
      var bodyIds = [];
      paras(o.body).forEach(function (p, i) { var e = make("p", null, p); e.id = id + "-b" + i; bodyIds.push(e.id); form.append(e); });
      if (bodyIds.length) d.setAttribute("aria-describedby", bodyIds.join(" "));
      if (o.list && o.list.length) { var ul = make("ul"); o.list.forEach(function (x) { ul.append(make("li", null, x)); }); form.append(ul); }
      paras(o.note).forEach(function (p) { form.append(make("p", "hint", p)); });

      var inputs = (o.fields || []).map(function (f, i) {
        var lab = make("label", "field");
        var span = make("span", null, f.label || "");
        var inp = make("input"); inp.type = "text"; inp.id = id + "-f" + i; inp.autocomplete = "off"; inp.spellcheck = false;
        if (f.value) inp.value = f.value;
        if (f.placeholder) inp.placeholder = f.placeholder;
        lab.htmlFor = inp.id;
        lab.append(span, inp);
        if (f.hint) lab.append(make("small", "hint", f.hint));
        form.append(lab);
        return inp;
      });

      var row = make("div", "svdialog-actions");
      var cancel = null;
      if (o.cancel !== null && !o.alertOnly) { cancel = make("button", "button outline", o.cancel || "Cancel"); cancel.type = "button"; row.append(cancel); }
      var ok = make("button", "button" + (o.danger ? " danger" : ""), o.ok || (o.alertOnly ? "OK" : "Continue")); ok.type = "submit";
      row.append(ok);
      form.append(row);
      d.append(form);

      function valid() { return o.match == null || (inputs[0] && inputs[0].value.trim() === o.match); }
      if (o.match != null) { ok.disabled = true; inputs[0].addEventListener("input", function () { ok.disabled = !valid(); }); }

      var done = false;
      function finish(v) {
        if (done) return; done = true;
        d.close(); d.remove();
        if (opener && opener.isConnected && opener.focus) opener.focus();
        resolve(v);
      }
      var opener = document.activeElement;
      var no = o.alertOnly ? undefined : inputs.length ? null : false;
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!valid()) return;
        finish(o.alertOnly ? undefined : inputs.length ? inputs.map(function (i) { return i.value.trim(); }) : true);
      });
      if (cancel) cancel.addEventListener("click", function () { finish(no); });
      d.addEventListener("cancel", function (e) { e.preventDefault(); finish(no); }); // Escape
      d.addEventListener("click", function (e) { if (e.target === d) finish(no); }); // the backdrop

      document.body.append(d);
      d.showModal();
      // Start on the typing box; for something destructive, on Cancel, so Enter can't do it by accident.
      (inputs[0] || (o.danger && cancel) || ok).focus();
    });
  }

  window.SVDialog = {
    open: open,
    confirm: function (o) { return open(o); },
    prompt: function (o) { return open(o); },
    alert: function (o) { return open(Object.assign({ title: "Something went wrong" }, typeof o === "string" ? { body: o } : o, { alertOnly: true })); },
  };
})();
