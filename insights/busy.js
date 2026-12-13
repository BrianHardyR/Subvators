// Loading states shared by Studio, the editor and Insights:
// - SVBusy.button(btn, on, label): a spinner and "Saving…" in place of the label; size stays put.
// - SVBusy.run(btn, label, promiseOrFn): the same around a job, restored when it ends.
// - SVBusy.skeleton(box, kind, n): grey placeholder shapes while a list or screen loads.
// - SVBusy.track(promise): the thin bar at the top of the window while any request is running.
(function () {
  "use strict";
  var kept = new WeakMap();

  function spinner() {
    var s = document.createElement("span");
    s.className = "spin"; s.setAttribute("aria-hidden", "true");
    return s;
  }

  function button(btn, on, label) {
    if (!btn) return;
    if (on) {
      if (kept.has(btn)) return;
      kept.set(btn, { kids: Array.from(btn.childNodes), width: btn.style.minWidth, disabled: btn.disabled });
      btn.style.minWidth = btn.offsetWidth ? btn.offsetWidth + "px" : "";
      var text = document.createElement("span");
      text.textContent = label || "Working…";
      btn.replaceChildren(spinner(), text);
      btn.setAttribute("aria-busy", "true");
      btn.classList.add("is-busy");
      if ("disabled" in btn) btn.disabled = true; else btn.setAttribute("aria-disabled", "true");
    } else {
      var k = kept.get(btn);
      if (!k) return;
      kept.delete(btn);
      btn.replaceChildren.apply(btn, k.kids);
      btn.style.minWidth = k.width;
      btn.removeAttribute("aria-busy");
      btn.removeAttribute("aria-disabled");
      btn.classList.remove("is-busy");
      if ("disabled" in btn) btn.disabled = k.disabled;
    }
  }

  function run(btn, label, job) {
    button(btn, true, label);
    var p;
    try { p = Promise.resolve(typeof job === "function" ? job() : job); } catch (e) { p = Promise.reject(e); }
    return p.finally(function () { button(btn, false); });
  }

  // Shapes for each kind of list; real content replaces them when it arrives.
  var SHAPES = {
    recents: function () { return block("skel-card", [line("w30"), line("w80 tall"), line("w50")]); },
    cards: function () { return block("skel-row", [circle(), block("skel-lines", [line("w60"), line("w40")])]); },
    rows: function () { return block("skel-row", [block("skel-lines", [line("w70"), line("w30")])]); },
    detail: function () { return block("skel-detail", [line("w20"), line("w60 tall"), line("w40"), block("skel-grid", [tile(), tile(), tile(), tile()])]); },
    editor: function () { return block("skel-detail", [line("w50 tall"), line("w30"), block("skel-panel", [line("w30"), line("w90"), line("w90")]), block("skel-panel", [line("w40"), line("w90"), line("w70")])]); },
    dashboard: function () { return block("skel-detail", [block("skel-grid", [tile(), tile(), tile(), tile()]), block("skel-panel", [line("w40"), line("w90 tall"), line("w80 tall"), line("w60 tall")]), block("skel-panel", [line("w40"), line("w90 tall"), line("w70 tall")])]); },
  };
  function block(cls, kids) { var d = document.createElement("div"); d.className = cls; (kids || []).forEach(function (k) { d.append(k); }); return d; }
  function line(w) { return block("skel " + w.split(" ").map(function (c) { return "skel-" + c; }).join(" ")); }
  function circle() { return block("skel skel-circle"); }
  function tile() { return block("skel skel-tile"); }

  function skeleton(box, kind, n, label) {
    if (!box) return;
    box.textContent = "";
    box.setAttribute("aria-busy", "true");
    var wrap = block("skeleton skeleton-" + kind);
    wrap.setAttribute("role", "status");
    var sr = document.createElement("span"); sr.className = "sr-only"; sr.textContent = label || "Loading…";
    wrap.append(sr);
    for (var i = 0; i < (n || 1); i++) { var s = SHAPES[kind] ? SHAPES[kind]() : line("w90"); s.setAttribute("aria-hidden", "true"); wrap.append(s); }
    box.append(wrap);
  }
  // Real content arrived: drop the busy flag (callers replace the children themselves).
  function done(box) { if (box) box.removeAttribute("aria-busy"); }

  // The top bar: shown only for requests that take longer than a moment, so quick ones don't flicker.
  var pending = 0, timer = null, bar = null;
  function setBar(on) {
    if (!bar) { bar = document.createElement("div"); bar.className = "loadbar"; bar.setAttribute("aria-hidden", "true"); document.body.append(bar); }
    bar.classList.toggle("on", on);
  }
  function track(p) {
    pending++;
    if (pending === 1) { clearTimeout(timer); timer = setTimeout(function () { if (pending) setBar(true); }, 180); }
    var end = function () { pending = Math.max(0, pending - 1); if (!pending) { clearTimeout(timer); setBar(false); } };
    Promise.resolve(p).then(end, end);
    return p;
  }

  window.SVBusy = { button: button, run: run, skeleton: skeleton, done: done, track: track, spinner: spinner };
})();
