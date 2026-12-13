// First-visit tours: a short step-by-step guide that points at parts of the page. Each shows once per
// browser (remembered in localStorage when the browser allows it) and can be replayed from Help.
// The written how-to guides are separate (app/studio/help); tours only point things out.

export type TourStep = {
  /** What to point at: a CSS selector, an element, or a function finding one. Skipped when not on screen. */
  target?: string | Element | (() => Element | null);
  title: string;
  text: string;
};
export type TourOptions = { force?: boolean; label?: string; doneLabel?: string };

const PREFIX = "sv-guide-";
type Running = { name: string; card: HTMLElement; spot: Element | null; back: Element | null; onKey: (e: KeyboardEvent) => void; onClick: (e: MouseEvent) => void };
let current: Running | null = null;

export function tourSeen(name: string): boolean { try { return localStorage.getItem(PREFIX + name) === "done"; } catch { return false; } }
function remember(name: string): void { try { localStorage.setItem(PREFIX + name, "done"); } catch { /* private window: show again next time */ } }
/** Forget every tour, so each shows again on its page. */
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

export function stopTour(done = false): void {
  if (!current) return;
  const c = current;
  current = null;
  c.spot?.classList.remove("guide-spot");
  c.card.remove();
  document.removeEventListener("keydown", c.onKey);
  document.removeEventListener("click", c.onClick, true);
  if (done) remember(c.name);
  if (c.back instanceof HTMLElement && c.back.isConnected) try { c.back.focus({ preventScroll: true }); } catch { /* ignore */ }
}
export const tourRunning = (): boolean => current !== null;

/** Starts a tour unless it was seen before (options.force shows it anyway). Returns true if it started. */
export function runTour(name: string, steps: TourStep[], options: TourOptions = {}): boolean {
  if (!options.force && tourSeen(name)) return false;
  stopTour(false);
  const list = steps.filter((s) => !s.target || find(s.target));
  if (!list.length) return false;

  const card = make("section", "guide");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", options.label || "Guide");
  card.tabIndex = -1;
  const count = make("p", "guide-count"), title = make("h2", "guide-title"), text = make("p", "guide-text"), row = make("div", "guide-row");
  const skip = make("button", "link guide-skip", "Skip the guide"), back = make("button", "button outline small", "Back"), next = make("button", "button small", "Next");
  for (const b of [skip, back, next]) b.type = "button";
  row.append(skip, make("span", "guide-gap"), back, next);
  card.append(count, title, text, row);
  document.body.append(card);

  let i = 0;
  const run: Running = {
    name, card, spot: null, back: document.activeElement,
    onKey: (e) => { if (e.key === "Escape") stopTour(true); },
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
      if (r.top < 70 || r.bottom > window.innerHeight - card.offsetHeight - 110) t.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    count.textContent = list.length > 1 ? `${i + 1} of ${list.length}` : "";
    count.hidden = list.length < 2;
    title.textContent = s.title;
    text.textContent = s.text;
    back.hidden = i === 0;
    next.textContent = i === list.length - 1 ? options.doneLabel || "Got it" : "Next";
    skip.hidden = i === list.length - 1;
    card.focus({ preventScroll: true });
  };
  next.addEventListener("click", () => { if (i < list.length - 1) { i++; show(); } else stopTour(true); });
  back.addEventListener("click", () => { if (i > 0) { i--; show(); } });
  skip.addEventListener("click", () => stopTour(true));
  document.addEventListener("keydown", run.onKey);
  setTimeout(() => { if (current === run) document.addEventListener("click", run.onClick, true); }, 0);
  show();
  return true;
}
