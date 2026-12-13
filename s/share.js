// Share a form link: a QR code to scan from the screen, plus Share, Copy and Save the QR as a picture.
// Used by Studio (team members' links and the Links panel) and by enumerators' phones. Needs
// /vendor/qrcode-generator.js loaded first. The QR is always dark on white, so phones can read it.
//   SVShare.open({ title, url, note, file })  -> resolves when closed
//   SVShare.svg(url)                          -> the QR as an SVG string
(function () {
  "use strict";
  var css = [
    ".svshare { width: min(420px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); overflow: auto; padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--paper); color: var(--ink); box-shadow: 0 24px 60px rgba(17, 22, 17, .28); }",
    ".svshare::backdrop { background: rgba(17, 22, 17, .45); }",
    ".svshare .in { display: grid; gap: 12px; padding: 22px; }",
    ".svshare h2 { margin: 0; font: 500 1.4rem/1.25 var(--serif); overflow-wrap: anywhere; }",
    ".svshare .qr { justify-self: center; width: min(260px, 100%); aspect-ratio: 1; padding: 12px; background: #fff; border: 1px solid var(--line); border-radius: 12px; }",
    ".svshare .qr svg { display: block; width: 100%; height: 100%; }",
    ".svshare .url { margin: 0; font: 600 16px/1.4 var(--sans); color: var(--burgundy); overflow-wrap: anywhere; user-select: all; }",
    ".svshare .note { margin: 0; font-size: 15px; line-height: 1.45; color: var(--muted); }",
    ".svshare .acts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }",
    ".svshare button { min-height: 48px; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--forest); background: var(--white); color: var(--forest); font: 600 16px var(--sans); cursor: pointer; }",
    ".svshare button.main { background: var(--forest); color: var(--white); grid-column: 1 / -1; }",
    ".svshare button.close { border-color: transparent; background: none; grid-column: 1 / -1; }",
    ".svshare button:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }",
  ].join("\n");

  function make(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function code(url) { var q = window.qrcode(0, "M"); q.addData(url); q.make(); return q; }

  // One path for all the dark squares, with a quiet zone of 4 modules as the standard asks.
  function svg(url) {
    var q = code(url), n = q.getModuleCount(), m = 4, size = n + m * 2, d = "";
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += "M" + (c + m) + " " + (r + m) + "h1v1h-1z";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges" role="img" aria-label="QR code for ' + url.replace(/[<>&"]/g, "") + '"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#111611"/></svg>';
  }
  // A PNG (for WhatsApp, posters and slides), 10 pixels a module.
  function png(url, title) {
    var q = code(url), n = q.getModuleCount(), m = 4, s = 10, size = (n + m * 2) * s, label = title ? 64 : 0;
    var cv = document.createElement("canvas"); cv.width = size; cv.height = size + label;
    var g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = "#111611";
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect((c + m) * s, (r + m) * s, s, s);
    if (title) { g.font = "600 24px Figtree, system-ui, sans-serif"; g.textAlign = "center"; g.fillText(title.length > 40 ? title.slice(0, 39) + "…" : title, size / 2, size + 36, size - 40); }
    return new Promise(function (res) { cv.toBlob(res, "image/png"); });
  }

  function open(o) {
    if (!document.getElementById("svshare-css")) { var st = make("style"); st.id = "svshare-css"; st.textContent = css; document.head.append(st); }
    return new Promise(function (resolve) {
      var dlg = make("dialog", "svshare"); dlg.setAttribute("aria-labelledby", "svshare-h");
      var box = make("div", "in");
      var h = make("h2", null, o.title || "Share the form"); h.id = "svshare-h";
      var qr = make("div", "qr"); qr.innerHTML = svg(o.url);
      var url = make("p", "url", o.url.replace(/^https?:\/\//, ""));
      box.append(h, qr, url);
      if (o.note) box.append(make("p", "note", o.note));
      var acts = make("div", "acts");
      var feedback = function (b, text) { var old = b.textContent; b.textContent = text; setTimeout(function () { b.textContent = old; }, 2000); };
      if (navigator.share) {
        var share = make("button", "main", "Share…"); share.type = "button";
        share.addEventListener("click", function () { navigator.share({ title: o.shareTitle || o.title, url: o.url }).catch(function () {}); });
        acts.append(share);
      }
      var copy = make("button", navigator.share ? null : "main", "Copy link"); copy.type = "button";
      copy.addEventListener("click", function () {
        (navigator.clipboard ? navigator.clipboard.writeText(o.url) : Promise.reject()).then(function () { feedback(copy, "Copied"); }, function () {
          var sel = window.getSelection(), rg = document.createRange(); rg.selectNodeContents(url); sel.removeAllRanges(); sel.addRange(rg); feedback(copy, "Selected: copy it");
        });
      });
      var save = make("button", null, "Save QR image"); save.type = "button";
      save.addEventListener("click", function () {
        png(o.url, o.label).then(function (blob) {
          var a = make("a"); a.href = URL.createObjectURL(blob); a.download = (o.file || "form-link") + "-qr.png";
          document.body.append(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
        });
      });
      var close = make("button", "close", "Close"); close.type = "button";
      close.addEventListener("click", function () { dlg.close(); });
      acts.append(copy, save, close);
      box.append(acts); dlg.append(box);
      dlg.addEventListener("close", function () { dlg.remove(); resolve(); });
      dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
      document.body.append(dlg);
      dlg.showModal();
      (navigator.share ? acts.firstChild : copy).focus();
    });
  }

  window.SVShare = { open: open, svg: svg };
})();
