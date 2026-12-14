// Subvators Hub, the public website. Motion vocabulary and timings are defined in DESIGN.md and site.css.
// The page itself is plain HTML (app/index.html) so it reads fully without this script; this only adds motion
// and the few interactive parts.

import { photo, photoSet, type PhotoId } from "@shared/photos.js";

const root = document.documentElement;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const all = <T extends Element = HTMLElement>(selector: string, within: ParentNode = document): T[] =>
  Array.from(within.querySelectorAll<T>(selector));
root.classList.add("js");

// ---- Where this visit began (for the contact form) ----
// The site before and the campaign in the first address of the visit, kept for this tab only, so a message
// sent later from the contact page can say where the visitor came from (app/site/contact.ts reads it).
try {
  if (!sessionStorage.getItem("sv-landing")) {
    const params = new URLSearchParams(location.search);
    let ref = "";
    try { const from = document.referrer ? new URL(document.referrer) : null; if (from && from.host !== location.host) ref = from.host; } catch { /* no referrer */ }
    const landing: Record<string, string> = { ref };
    for (const k of ["utm_source", "utm_medium", "utm_campaign"]) landing[k] = (params.get(k) ?? "").slice(0, 100);
    sessionStorage.setItem("sv-landing", JSON.stringify(landing));
  }
} catch { /* storage blocked: the contact form uses its own page's address only */ }

// ---- Header menu (tablet and phone) ----
const header = document.querySelector<HTMLElement>("[data-header]");
const menuButton = document.querySelector<HTMLButtonElement>("[data-menu-button]");
const nav = document.querySelector<HTMLElement>("[data-site-nav]");

function closeMenu(): void {
  if (!nav || !menuButton) return;
  nav.classList.remove("is-open");
  menuButton.setAttribute("aria-expanded", "false");
}

if (menuButton && nav) {
  menuButton.addEventListener("click", () => {
    const isOpen = nav.classList.toggle("is-open");
    menuButton.setAttribute("aria-expanded", String(isOpen));
  });
  nav.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) closeMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
  });
  document.addEventListener("click", (event) => {
    if (header && event.target instanceof Node && !header.contains(event.target)) closeMenu();
  });
}

// ---- Rise: split the headline into words ----
const riseEl = document.querySelector<HTMLElement>("[data-rise]");
if (riseEl && !reduceMotion) {
  const fullText = (riseEl.textContent ?? "").replace(/\s+/g, " ").trim();
  let wordIndex = 0;
  const words: HTMLElement[] = [];
  for (const node of Array.from(riseEl.childNodes)) {
    const accent = node.nodeType === Node.ELEMENT_NODE;
    for (const word of (node.textContent ?? "").trim().split(/\s+/).filter(Boolean)) {
      const outer = document.createElement("span");
      const inner = document.createElement("span");
      outer.className = "word";
      if (accent) inner.className = "is-accent";
      inner.style.setProperty("--i", String(wordIndex++));
      inner.textContent = word;
      outer.append(inner);
      words.push(outer);
    }
  }
  riseEl.setAttribute("aria-label", fullText);
  riseEl.replaceChildren();
  words.forEach((w, i) => riseEl.append(...(i ? [" ", w] : [w])));
}

for (const ledger of all(".ledger")) {
  Array.from(ledger.children).forEach((child, i) => { if (child instanceof HTMLElement) child.style.setProperty("--i", String(i)); });
}
all(".tile").forEach((tile, i) => tile.style.setProperty("--o", String(i % 8)));

// ---- Count: the two real figures count up once ----
function countUp(el: HTMLElement): void {
  const target = Number(el.dataset.count);
  const suffix = el.dataset.suffix ?? "";
  if (reduceMotion) { el.textContent = target + suffix; return; }
  const start = performance.now();
  const frame = (now: number): void => {
    const progress = Math.min(1, Math.max(0, (now - start) / 800));
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(target * eased) + suffix;
    if (progress < 1) requestAnimationFrame(frame);
  };
  frame(start);
}

// ---- Reveal each section once as it arrives ----
const revealEls = all(".reveal");
function reveal(section: Element): void {
  section.classList.add("is-visible");
  all("[data-count]", section).forEach(countUp);
}

if (!reduceMotion && "IntersectionObserver" in window) {
  root.classList.add("js-motion");
  const revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      reveal(entry.target);
      revealObserver.unobserve(entry.target);
    }
  }, { threshold: 0.08 });
  revealEls.forEach((el) => revealObserver.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"));
}

// ---- Pass: hero collage, at most three photos on screen ----
type Partner = { name: string; label: string; photos: [id: PhotoId, alt: string][] };
// To add a partner to the hero, add one entry here: name, label, then three photos (id from shared/photos.ts, alt).
// Only use photos that belong to that partner: the caption credits the organisation for each photo.
const heroPartnerImages: Partner[] = [
  { name: "YADEN East Africa", label: "Youth civic evidence", photos: [
    ["yaden-dialogue", "YADEN East Africa community dialogue session"],
    ["yaden-artwork", "YADEN East Africa strategic engagement activity"],
    ["yaden-workshop", "YADEN East Africa youth mobilisation workshop"],
  ] },
  { name: "Spills of Eden", label: "Wellness enterprise", photos: [
    ["spills-wellness", "Spills of Eden nature-based wellness activity"],
    ["spills-visit", "Spills of Eden restorative space visit"],
    ["spills-garden", "Spills of Eden wellness and local knowledge evidence"],
  ] },
  { name: "Carledorian", label: "Food enterprise", photos: [
    ["carledorian-food", "Carledorian food enterprise display"],
    ["carledorian-products", "Carledorian local product and value-chain activity"],
    ["carledorian-evidence", "Carledorian product evidence from partner activity"],
  ] },
  { name: "INTARCH", label: "Participatory design", photos: [
    ["intarch-drawing", "Young people drawing on large sheets of paper on the floor during an INTARCH design workshop"],
    ["intarch-model", "A group looking at a handmade site model during an INTARCH participatory design session"],
    ["intarch-group", "Workshop participants arranging sheets of paper on the floor during an INTARCH group exercise"],
  ] },
];
// The hero photos' display width, as in index.html.
const HERO_SIZES = "(min-width: 1024px) 25vw, 60vw";
const heroImage = (id: PhotoId, alt = ""): HTMLImageElement => {
  const img = new Image();
  img.sizes = HERO_SIZES;
  img.srcset = photoSet(id);
  img.src = photo(id);
  img.alt = alt;
  return img;
};

const stage = document.querySelector<HTMLElement>("[data-hero-stage]");
const caption = document.querySelector<HTMLElement>("[data-hero-caption]");
const pauseButton = document.querySelector<HTMLButtonElement>("[data-hero-pause]");

if (stage && caption) {
  type Shot = { id: PhotoId; alt: string; name: string; label: string };
  const sequence: Shot[] = heroPartnerImages.flatMap((p) => p.photos.map(([id, alt]) => ({ id, alt, name: p.name, label: p.label })));
  const HERO_STEP_MS = 4000;
  let mainIndex = 0; // the photo in the main place; matches the markup in index.html
  let paused = false;
  let offscreen = false;
  let timer: number | null = null;
  const itemAt = (i: number): Shot => sequence[((i % sequence.length) + sequence.length) % sequence.length] as Shot;
  let lastName = itemAt(mainIndex).name;

  const updateCaption = (): void => {
    const item = itemAt(mainIndex);
    const [label, name] = Array.from(caption.children);
    if (label) label.textContent = item.label;
    if (name) name.textContent = item.name;
    if (item.name !== lastName) {
      caption.classList.remove("is-swapping");
      void caption.offsetWidth;
      caption.classList.add("is-swapping");
    }
    lastName = item.name;
  };

  const stepHero = (): void => {
    for (const photo of Array.from(stage.children)) {
      if (!(photo instanceof HTMLElement)) continue;
      const next = Number(photo.dataset.pos) + 1;
      photo.dataset.pos = String(next);
      if (next >= 4) window.setTimeout(() => photo.remove(), 2200);
    }
    mainIndex += 1;
    const item = itemAt(mainIndex + 1);
    const el = document.createElement("div");
    el.className = "hero-photo";
    el.dataset.pos = "0";
    el.append(heroImage(item.id, item.alt));
    stage.append(el);
    void el.offsetWidth;
    el.dataset.pos = "1";
    updateCaption();
    // warm the cache for the photo after this one
    heroImage(itemAt(mainIndex + 2).id);
  };

  const syncHero = (): void => {
    const shouldRun = !paused && !offscreen && !reduceMotion && !document.hidden;
    if (shouldRun && timer === null) timer = window.setInterval(stepHero, HERO_STEP_MS);
    if (!shouldRun && timer !== null) { window.clearInterval(timer); timer = null; }
  };

  if (pauseButton) {
    if (reduceMotion) pauseButton.hidden = true;
    pauseButton.addEventListener("click", () => {
      paused = !paused;
      pauseButton.setAttribute("aria-pressed", String(paused));
      pauseButton.textContent = paused ? "Play" : "Pause";
      syncHero();
    });
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      for (const entry of entries) { offscreen = !entry.isIntersecting; syncHero(); }
    }).observe(stage);
  }
  document.addEventListener("visibilitychange", syncHero);
  syncHero();
}

// ---- Partners: one row open at a time ----
const partners = all("[data-partner-list] .partner");
for (const partner of partners) {
  partner.querySelector(".partner-toggle")?.addEventListener("click", () => {
    const willOpen = !partner.classList.contains("is-open");
    for (const other of partners) {
      const open = other === partner && willOpen;
      other.classList.toggle("is-open", open);
      other.querySelector(".partner-toggle")?.setAttribute("aria-expanded", String(open));
    }
  });
}

// ---- Evidence stories: open a photo in place ----
const tiles = all("[data-story-mosaic] .tile");
const viewer = document.querySelector<HTMLElement>("[data-story-viewer]");
const viewerImage = viewer?.querySelector<HTMLImageElement>("[data-viewer-image]");
const viewerTitle = viewer?.querySelector<HTMLElement>("[data-viewer-title]");
const viewerWho = viewer?.querySelector<HTMLElement>("[data-viewer-who]");
const viewerCount = viewer?.querySelector<HTMLElement>("[data-viewer-count]");

if (viewer && viewerImage && viewerTitle && viewerWho && viewerCount && tiles.length) {
  let current = 0;
  let lastTile: HTMLElement | null = null;

  const openStory = (i: number): void => {
    current = (i + tiles.length) % tiles.length;
    const tile = tiles[current];
    const img = tile?.querySelector("img");
    if (!tile || !img) return;
    viewerImage.classList.remove("is-entering");
    viewerImage.sizes = "(min-width: 1024px) 60vw, 100vw";
    viewerImage.srcset = img.srcset;
    viewerImage.src = img.getAttribute("src") ?? "";
    viewerImage.alt = img.alt;
    void viewerImage.offsetWidth;
    viewerImage.classList.add("is-entering");
    viewerTitle.textContent = tile.querySelector(".tile-caption")?.firstChild?.textContent?.trim() ?? "";
    viewerWho.textContent = tile.dataset.who ?? "";
    viewerCount.textContent = `${current + 1} of ${tiles.length}`;
    if (viewer.hidden) {
      viewer.hidden = false;
      viewer.querySelector("[data-viewer-inner]")?.scrollIntoView({ block: "nearest" });
      viewer.querySelector<HTMLElement>('[data-viewer-step="1"]')?.focus({ preventScroll: true });
    }
  };

  const closeStory = (): void => {
    viewer.hidden = true;
    lastTile?.focus({ preventScroll: true });
  };

  tiles.forEach((tile, i) => tile.addEventListener("click", () => { lastTile = tile; openStory(i); }));
  for (const button of all("[data-viewer-step]", viewer)) {
    button.addEventListener("click", () => openStory(current + Number(button.dataset.viewerStep)));
  }
  viewer.querySelector("[data-viewer-close]")?.addEventListener("click", closeStory);
  viewer.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeStory();
    else if (event.key === "ArrowRight") openStory(current + 1);
    else if (event.key === "ArrowLeft") openStory(current - 1);
  });
}

export {};
