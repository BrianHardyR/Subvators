// First-time guides: a short step-by-step tour that points at parts of the page.
// Each guide shows once per browser (remembered in localStorage when the browser allows it).
// Used by Studio, the form editor and Insights. "Show the guides again" on the Team tab resets them.
(function () {
  "use strict";
  var PREFIX = "sv-guide-";
  var current = null;

  function seen(name) { try { return localStorage.getItem(PREFIX + name) === "done"; } catch (e) { return false; } }
  function remember(name) { try { localStorage.setItem(PREFIX + name, "done"); } catch (e) { /* private window: show again next time */ } }
  function resetAll() {
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(PREFIX) === 0) localStorage.removeItem(k); }); } catch (e) { /* nothing stored */ }
  }

  function make(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function visible(n) { return n && n.isConnected && n.getClientRects().length > 0 && !n.closest("[hidden]"); }
  function find(t) {
    if (!t) return null;
    var n = typeof t === "function" ? t() : typeof t === "string" ? document.querySelector(t) : t;
    return visible(n) ? n : null;
  }

  function stop(done) {
    if (!current) return;
    var c = current; current = null;
    if (c.spot) c.spot.classList.remove("guide-spot");
    c.card.remove();
    document.removeEventListener("keydown", c.onKey);
    document.removeEventListener("click", c.onClick, true);
    if (done) remember(c.name);
    if (c.back && c.back.isConnected) try { c.back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  // steps: [{ target, title, text }]; a step whose target isn't on screen is skipped.
  // options.force shows it even if seen before. Returns true if the guide started.
  function run(name, steps, options) {
    options = options || {};
    if (!options.force && seen(name)) return false;
    stop(false);
    var list = steps.filter(function (s) { return !s.target || find(s.target); });
    if (!list.length) return false;

    var card = make("section", "guide");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", options.label || "Guide");
    card.tabIndex = -1;
    var count = make("p", "guide-count");
    var title = make("h2", "guide-title");
    var text = make("p", "guide-text");
    var row = make("div", "guide-row");
    var skip = make("button", "link guide-skip", "Skip the guide");
    var back = make("button", "button outline small", "Back");
    var next = make("button", "button small", "Next");
    [skip, back, next].forEach(function (b) { b.type = "button"; });
    row.append(skip, make("span", "guide-gap"), back, next);
    card.append(count, title, text, row);
    document.body.append(card);

    var i = 0;
    current = { name: name, card: card, spot: null, back: document.activeElement, onKey: null, onClick: null };
    function show() {
      var s = list[i];
      if (current.spot) current.spot.classList.remove("guide-spot");
      var t = find(s.target);
      current.spot = t;
      if (t) {
        t.classList.add("guide-spot");
        var r = t.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - card.offsetHeight - 110) t.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      count.textContent = list.length > 1 ? (i + 1) + " of " + list.length : "";
      count.hidden = list.length < 2;
      title.textContent = s.title;
      text.textContent = s.text;
      back.hidden = i === 0;
      next.textContent = i === list.length - 1 ? (options.doneLabel || "Got it") : "Next";
      skip.hidden = i === list.length - 1;
      card.focus({ preventScroll: true });
    }
    next.addEventListener("click", function () { if (i < list.length - 1) { i++; show(); } else stop(true); });
    back.addEventListener("click", function () { if (i > 0) { i--; show(); } });
    skip.addEventListener("click", function () { stop(true); });
    current.onKey = function (e) { if (e.key === "Escape") stop(true); };
    document.addEventListener("keydown", current.onKey);
    // Tapping anything else on the page ends the guide and still does what was tapped.
    current.onClick = function (e) { if (!card.contains(e.target)) stop(true); };
    setTimeout(function () { if (current && current.card === card) document.addEventListener("click", current.onClick, true); }, 0);
    show();
    return true;
  }

  window.SVGuide = { run: run, stop: function () { stop(false); }, seen: seen, resetAll: resetAll, active: function () { return Boolean(current); } };
})();
