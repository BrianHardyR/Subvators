// Insights filters: one place holds them (filters.ts), and every figure on the dashboard follows them.
// The last test sets hundreds of random filter combinations and recounts every chart from the raw answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Filters, tally, type Key } from "../app/studio/insights/filters.js";
import { Dashboard, type Entry } from "../app/studio/insights/engine.js";
import { bins, niceMax, quantile, ticks } from "../app/studio/insights/scale.js";
import type { InsightsData, ResponseRow } from "../shared/api/insights.js";
import type { FormDefinition } from "../shared/form.js";

type R = { uid: string; g: string; c: string[]; at: [number, number] | null };
const people: R[] = [
  { uid: "a", g: "f", c: ["x", "y"], at: [1, 1] },
  { uid: "b", g: "m", c: ["y"], at: [5, 5] },
  { uid: "c", g: "f", c: [], at: null },
  { uid: "d", g: "m", c: ["x"], at: [1.5, 1.2] },
];
function make(): Filters<R> {
  const f = new Filters<R>(people, (r) => r.uid, (r) => r.at);
  f.add({ id: "g", keysOf: (r) => r.g });
  f.add({ id: "c", keysOf: (r) => r.c });
  return f;
}
const uids = (rs: R[]): string => rs.map((r) => r.uid).join("");

test("answers on one chart widen, filters on different charts narrow", () => {
  const f = make();
  f.toggle("g", "f");
  assert.equal(uids(f.rows()), "ac");
  f.toggle("g", "m");
  assert.equal(uids(f.rows()), "abcd");
  f.toggle("c", "x");
  assert.equal(uids(f.rows()), "ad");
  f.toggle("g", "f");
  assert.equal(uids(f.rows()), "d");
});

test("several answers match when any one is picked, and a chart's own filter is left out of its rows", () => {
  const f = make();
  f.set("c", ["y"]);
  assert.equal(uids(f.rows()), "ab");
  assert.equal(uids(f.rows("c")), "abcd");
  f.set("g", ["m"]);
  assert.equal(uids(f.rows("c")), "bd");
  assert.equal(uids(f.rows("g")), "ab");
  assert.deepEqual(tally(f.rows("c"), (r) => r.c, ["x", "y", "z"]), [{ key: "x", value: 1 }, { key: "y", value: 1 }, { key: "z", value: 0 }]);
});

test("clearing one chart, the theme, the area or everything", () => {
  let n = 0;
  const f = new Filters<R>(people, (r) => r.uid, (r) => r.at, () => n++);
  f.add({ id: "g", keysOf: (r) => r.g });
  f.set("g", ["f"]);
  f.setTheme({ id: "q1:0", name: "T", uids: new Set(["a", "b"]) });
  f.setArea({ s: 0, w: 0, n: 2, e: 2 });
  assert.equal(uids(f.rows()), "a");
  assert.equal(uids(f.rows("area")), "a");
  assert.equal(uids(f.rows("theme")), "a");
  f.clear("g");
  assert.equal(uids(f.rows()), "a");
  assert.equal(uids(f.rows("theme")), "ad");
  f.setTheme({ id: "q1:0", name: "T", uids: new Set() }); // picking the theme already on turns it off
  assert.equal(f.theme, null);
  f.set("g", ["m"]);
  f.clearAll();
  assert.equal(f.any(), false);
  assert.equal(uids(f.rows()), "abcd");
  assert.equal(n, 7);
  assert.equal(f.version, 7);
});

test("filters on unknown charts are ignored, and restore keeps only charts and answers still there", () => {
  const f = make();
  f.set("nope", ["x"]);
  assert.equal(f.any(), false);
  f.set("g", ["f", "f", "m"]);
  assert.deepEqual(f.picked("g"), ["f", "m"]);
  f.set("c", ["x"]);
  const saved = f.snapshot();
  const g = make();
  g.restore({ ...saved, picks: { ...saved.picks, gone: ["x"] } }, (id) => (id === "g" ? ["f"] : id === "c" ? ["x", "y"] : undefined), null);
  assert.deepEqual(g.picked("g"), ["f"]);
  assert.deepEqual(g.picked("c"), ["x"]);
  assert.deepEqual(g.active(), ["g", "c"]);
});

test("chart arithmetic", () => {
  assert.deepEqual(ticks(0, 100, 4), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(ticks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  assert.equal(niceMax(37), 40);
  assert.equal(niceMax(0), 1);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.deepEqual(bins([3, 7, 12, 19], 4), { starts: [0, 5, 10, 15], step: 5 });
});

// ---------- the whole dashboard against a recount from the raw answers ----------
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const en = (t: string): Record<string, string> => ({ en: t });
const def: FormDefinition = {
  id: "t", mode: "both", languages: ["en"], title: en("Test"),
  questions: [
    { id: "consent", type: "consent", text: en("OK?") },
    { id: "gender", type: "one", text: en("Gender"), options: [{ id: "f", label: en("Female") }, { id: "m", label: en("Male") }, { id: "o", label: en("Other") }] },
    { id: "needs", type: "many", text: en("Needs"), other: true, options: ["water", "food", "school", "work", "health"].map((id) => ({ id, label: en(id) })) },
    { id: "often", type: "scale", text: en("How often"), options: ["never", "some", "often", "always"].map((id) => ({ id, label: en(id) })) },
    { id: "rate", type: "score", text: en("Rate"), min: 0, max: 10 },
    { id: "age", type: "number", text: en("Age") },
    { id: "why", type: "text", text: en("Why") },
  ],
};
function data(seed: number, n: number): InsightsData {
  const r = rng(seed), pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const responses: ResponseRow[] = Array.from({ length: n }, (_, i) => {
    const a: ResponseRow["a"] = {};
    if (r() > 0.1) a.gender = pick(["f", "m", "o"]);
    if (r() > 0.15) a.needs = ["water", "food", "school", "work", "health"].filter(() => r() > 0.6);
    if (r() > 0.2) a.often = pick(["never", "some", "often", "always"]);
    if (r() > 0.1) a.rate = Math.floor(r() * 11);
    if (r() > 0.2) a.age = 15 + Math.floor(r() * 60);
    const day = 1 + Math.floor(r() * 9);
    return {
      uid: `u${i}`, v: 1, lang: "en", e: r() > 0.5 ? pick(["Amina", "Baraka"]) : null, started: `2026-03-0${day}T10:00:00Z`, finished: null, received: `2026-03-0${day}T10:30:00Z`,
      complete: r() > 0.3, lat: r() > 0.3 ? -1 + r() : null, lng: r() > 0.3 ? 36 + r() : null, a, l: r() > 0.5 ? "Radio" : null, by: pick(["respondent", "enumerator", null]), geo: null, place: null,
    };
  });
  return {
    ratingRanges: {}, form: { id: "t", title: "Test", mode: "both", status: "published" }, definition: def, version: 1, allVersions: false, versions: [], test: false,
    counts: { total: n, refused: 0, complete: 0 }, responses, links: ["Radio"], enumerators: [], targets: null, models: [], analysis: null,
    themes: { why: { themes: [{ name: "Some", uids: responses.filter((_, i) => i % 3 === 0).map((x) => x.uid) }] } } as unknown as InsightsData["themes"],
  };
}
/** Counted the slow way, without filters.ts: does row d pass entry e's picked answers? */
function passes(dash: Dashboard, e: Entry, d: Dashboard["rows"][number]): boolean {
  const picked = dash.selected(e);
  if (!picked.length) return true;
  const k = e.keysOf(d);
  return (Array.isArray(k) ? k : [k]).some((x) => picked.includes(x));
}
function recount(dash: Dashboard, skip: Entry | null): Dashboard["rows"] {
  const a = dash.area, t = dash.theme;
  return dash.rows.filter((d) =>
    (!a || (d.r.lat != null && d.r.lng != null && d.r.lat >= a.s && d.r.lat <= a.n && d.r.lng >= a.w && d.r.lng <= a.e))
    && (!t || t.uids.has(d.r.uid))
    && dash.entries.every((e) => e === skip || passes(dash, e, d)));
}
function checkAll(dash: Dashboard, why: string): void {
  assert.equal(dash.shown, recount(dash, null).length, `${why}: respondents shown`);
  assert.equal(dash.filtered().length, dash.shown, `${why}: filtered rows`);
  for (const e of dash.entries) {
    if (e.chart === "none") continue;
    const rows = recount(dash, e).filter(e.answered), c = dash.counts(e);
    assert.equal(c.base, rows.length, `${why}: ${e.id} base`);
    for (const g of c.groups) {
      const want = rows.filter((d) => { const k = e.keysOf(d); return Array.isArray(k) ? k.includes(g.key as string) : k === g.key; }).length;
      assert.equal(g.value, want, `${why}: ${e.id} ${String(g.key)}`);
    }
    // Every answer given is one the chart draws.
    for (const d of rows) { const k = e.keysOf(d); for (const x of Array.isArray(k) ? k : [k]) assert.ok(e.keys.includes(x), `${why}: ${e.id} misses ${String(x)}`); }
  }
}

test("every chart's figures match a recount of the raw answers, whatever the filters", () => {
  for (const seed of [1, 2, 3]) {
    const D = data(seed, 160), dash = new Dashboard(D), r = rng(seed * 97);
    const filterable = dash.entries.filter((e) => e.chart !== "none" && e.keys.length);
    assert.ok(filterable.length >= 8, "charts to filter");
    checkAll(dash, "no filters");
    for (let step = 0; step < 150; step++) {
      const x = r();
      const e = filterable[Math.floor(r() * filterable.length)] as Entry;
      const k = e.keys[Math.floor(r() * e.keys.length)] as Key;
      if (x < 0.55) dash.toggle(e, k);
      else if (x < 0.7) dash.setFilters(e, e.keys.filter(() => r() > 0.6));
      else if (x < 0.8) dash.clear(e);
      else if (x < 0.87) dash.setTheme(r() > 0.5 ? { id: "why:0", name: "Some", uids: D.themes.why?.themes[0]?.uids ?? [] } : null);
      else if (x < 0.94) dash.setArea(r() > 0.4 ? { s: -1, w: 36, n: -1 + r(), e: 36 + r() } : null);
      else dash.clearAll();
      checkAll(dash, `seed ${seed} step ${step}`);
    }
  }
});

test("a new load of the same answers keeps the filters it can", () => {
  const a = new Dashboard(data(5, 80));
  const gender = a.entry("q:gender") as Entry, needs = a.entry("q:needs") as Entry;
  a.toggle(gender, "f");
  a.setFilters(needs, ["water", "food"]);
  a.setTheme({ id: "why:0", name: "Some", uids: [] });
  const b = new Dashboard(data(5, 90));
  b.restore(a.snapshot());
  assert.deepEqual(b.selected(b.entry("q:gender") as Entry), ["f"]);
  assert.deepEqual(b.selected(b.entry("q:needs") as Entry), ["water", "food"]);
  assert.equal(b.theme?.name, "Some");
  assert.equal(b.theme?.uids.size, 30); // the theme's people as they are now (every third of 90)
  checkAll(b, "restored");
  // A theme that is no longer there is dropped.
  const c = new Dashboard({ ...data(5, 90), themes: {} });
  c.restore(a.snapshot());
  assert.equal(c.theme, null);
  assert.equal(c.filteredEntries().length, 2);
});

test("bars keep their places while filtering", () => {
  const dash = new Dashboard(data(7, 120));
  const needs = dash.entry("q:needs") as Entry, before = [...needs.keys];
  dash.toggle(dash.entry("q:gender") as Entry, "m");
  assert.deepEqual(dash.counts(needs).groups.map((g) => g.key), before);
});
