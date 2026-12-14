// Tours: a short step-by-step walk through the page on screen, pointing at its real parts. Nothing moves
// away: the page stays usable underneath (no overlay), and closing the tour puts the scroll position and
// focus back where they were. Studio starts a page's tour from its "How this works" link, and a few tours
// also show by themselves on a first visit (remembered in localStorage when the browser allows it).
// The written how-to guides are separate (app/studio/help); a tour's last step can open its guide.

export type TourStep = {
  /** What to point at: a CSS selector, an element, or a function finding one. Skipped when not on screen. */
  target?: string | Element | (() => Element | null);
  title: string;
  text: string;
};
export type TourOptions = {
  /** Show it even if this browser has seen it before (a "How this works" link). */
  force?: boolean;
  label?: string;
  doneLabel?: string;
  /** A link on the last step, such as "Read the full guide". It closes the tour first. */
  more?: { label: string; run: () => void };
};

const PREFIX = "sv-guide-";
type Running = { name: string; card: HTMLElement; spot: Element | null; back: Element | null; scroll: number; onKey: (e: KeyboardEvent) => void; onClick: (e: MouseEvent) => void };
let current: Running | null = null;

function tourSeen(name: string): boolean { try { return localStorage.getItem(PREFIX + name) === "done"; } catch { return false; } }
function remember(name: string): void { try { localStorage.setItem(PREFIX + name, "done"); } catch { /* private window: show again next time */ } }
/** Forget every tour, so the first-visit ones show again on their pages. */
export function resetTours(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* nothing stored */ }
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const visible = (n: Element | null): n is Element => Boolean(n && n.isConnected && n.getClientRects().length > 0 && !n.closest("[hidden]"));
function find(t: TourStep["target"]): Element | null {
  if (!t) return null;
  const n = typeof t === "function" ? t() : typeof t === "string" ? document.querySelector(t) : t;
  return visible(n) ? n : null;
}
const calm = (): boolean => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/**
 * Ends the tour on screen. `done` remembers it as seen. `restore` puts the scroll position back where it was
 * when the tour started (not when a tap on the page ended it: that tap was somewhere the person chose).
 */
export function stopTour(done = false, restore = false): void {
  if (!current) return;
  const c = current;
  current = null;
  c.spot?.classList.remove("guide-spot");
  c.card.remove();
  document.removeEventListener("keydown", c.onKey, true);
  document.removeEventListener("click", c.onClick, true);
  if (done) remember(c.name);
  if (restore) window.scrollTo({ top: c.scroll, behavior: "instant" });
  if (c.back instanceof HTMLElement && c.back.isConnected) try { c.back.focus({ preventScroll: true }); } catch { /* ignore */ }
}

/** Starts a tour unless it was seen before (options.force shows it anyway). Returns true if it started. */
export function runTour(name: string, steps: TourStep[], options: TourOptions = {}): boolean {
  if (!options.force && tourSeen(name)) return false;
  stopTour(false);
  const list = steps.filter((s) => !s.target || find(s.target));
  if (!list.length) return false;

  const card = make("section", "guide");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", options.label || "Tour");
  card.tabIndex = -1;
  // The step's words are announced as they change; the buttons stay put so Next is always in the same place.
  const words = make("div", "guide-words");
  words.setAttribute("aria-live", "polite");
  const count = make("p", "guide-count"), title = make("h2", "guide-title"), text = make("p", "guide-text"), row = make("div", "guide-row");
  words.append(count, title, text);
  const skip = make("button", "link guide-skip", "Skip the tour"), back = make("button", "button outline small", "Back"), next = make("button", "button small", "Next");
  const more = options.more ? make("button", "link guide-more", options.more.label) : null;
  for (const b of [skip, back, next, more]) if (b) b.type = "button";
  row.append(skip, make("span", "guide-gap"), back, next);
  card.append(words);
  if (more) card.append(more);
  card.append(row);
  document.body.append(card);

  let i = 0;
  const buttons = (): HTMLElement[] => [...card.querySelectorAll<HTMLElement>("button")].filter((b) => !b.hidden);
  const run: Running = {
    name, card, spot: null, back: document.activeElement, scroll: window.scrollY,
    onKey: (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopTour(true, true); return; }
      // Keyboard focus stays inside the tour while it is open; a tap on the page still ends it.
      if (e.key !== "Tab") return;
      const bs = buttons(), first = bs[0], last = bs[bs.length - 1];
      if (!first || !last) return;
      const inside = e.target instanceof Node && card.contains(e.target);
      if (e.shiftKey && (!inside || e.target === first || e.target === card)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || e.target === last)) { e.preventDefault(); first.focus(); }
    },
    // Tapping anything else on the page ends the tour and still does what was tapped.
    onClick: (e) => { if (!(e.target instanceof Node) || !card.contains(e.target)) stopTour(true); },
  };
  current = run;
  const show = (): void => {
    const s = list[i];
    if (!s) return;
    run.spot?.classList.remove("guide-spot");
    const t = find(s.target);
    run.spot = t;
    if (t) {
      t.classList.add("guide-spot");
      const r = t.getBoundingClientRect();
      const room = window.innerHeight - card.offsetHeight - 24;
      if (r.top < 70 || r.bottom > room) t.scrollIntoView({ block: r.height > room - 70 ? "start" : "center", behavior: calm() ? "instant" : "smooth" });
    }
    count.textContent = list.length > 1 ? `${i + 1} of ${list.length}` : "";
    count.hidden = list.length < 2;
    title.textContent = s.title;
    text.textContent = s.text;
    const end = i === list.length - 1;
    back.hidden = i === 0;
    next.textContent = end ? options.doneLabel || "Done" : "Next";
    skip.hidden = end;
    if (more) more.hidden = !end;
    card.focus({ preventScroll: true });
  };
  next.addEventListener("click", () => { if (i < list.length - 1) { i++; show(); } else stopTour(true, true); });
  back.addEventListener("click", () => { if (i > 0) { i--; show(); } });
  skip.addEventListener("click", () => stopTour(true, true));
  more?.addEventListener("click", () => { stopTour(true); options.more?.run(); });
  document.addEventListener("keydown", run.onKey, true);
  setTimeout(() => { if (current === run) document.addEventListener("click", run.onClick, true); }, 0);
  show();
  return true;
}
