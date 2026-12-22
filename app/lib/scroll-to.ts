// Bringing one element into view: a search result's card, a finding, a model's result, "Jump to a question".
// The element may not be drawn yet (the page's data can still be loading), so it is looked for until it
// appears. Charts above it can still change height as they draw, so its place is checked once more after a
// moment and corrected. It flashes briefly so the eye finds it. Its CSS scroll-margin keeps it clear of the
// sticky bars. A newer call replaces an older one still waiting.
let latest = 0;

export function scrollToId(id: string, { smooth = false, wait = 8000 } = {}): void {
  const mine = ++latest, until = Date.now() + wait;
  const go = (el: HTMLElement): void => el.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  const look = (): void => {
    if (mine !== latest) return;
    const el = document.getElementById(id);
    if (!el) { if (Date.now() < until) setTimeout(look, 60); return; }
    go(el);
    el.classList.remove("flash");
    void el.offsetWidth; // restart the flash if it is still showing
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1400);
    setTimeout(() => {
      if (mine !== latest || !el.isConnected) return;
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      if (Math.abs(el.getBoundingClientRect().top - margin) > 8) go(el);
    }, smooth ? 900 : 500);
  };
  look();
}
