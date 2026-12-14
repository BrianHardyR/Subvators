// Insights filters: one place holds them (filters.ts), and every figure on the dashboard follows them.
// The last test sets hundreds of random filter combinations and recounts every chart from the raw answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Filters, tally, type Key } from "../app/studio/insights/filters.js";
import { Dashboard, type Entry } from "../app/studio/insights/engine.js";
import { buildVars, crosstab } from "../app/studio/insights/analysis.js";
import { NOT_THEMED, themeGroups } from "../app/studio/insights/themes.js";
import { questionColumns, toCsv } from "../app/studio/insights/csv.js";
import { bins, niceMax, quantile, ticks } from "../app/studio/insights/scale.js";
import type { InsightsData, ResponseRow } from "../shared/api/insights.js";
import type { AiThemesReply } from "../shared/api/ai.js";
import type { FormDefinition } from "../shared/form.js";

type R = { uid: string; g: string; c: string[]; at: [number, number] | null };
const people: R[] = [
  { uid: "a", g: "f", c: ["x", "y"], at: [1, 1] },
  { uid: "b", g: "m", c: ["y"], at: [5, 5] },
  { uid: "c", g: "f", c: [], at: null },
  { uid: "d", g: "m", c: ["x"], at: [1.5, 1.2] },
];
function make(): Filters<R> {
  const f = new Filters<R>(people, (r) => r.at);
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

test("clearing one chart, the area or everything", () => {
  let n = 0;
  const f = new Filters<R>(people, (r) => r.at, () => n++);
  f.add({ id: "g", keysOf: (r) => r.g });
  f.set("g", ["f"]);
  f.setArea({ s: 0, w: 0, n: 2, e: 2 });
  assert.equal(uids(f.rows()), "a");
  assert.equal(uids(f.rows("area")), "ac");
  assert.equal(uids(f.rows("g")), "ad");
  f.clear("g");
  assert.equal(uids(f.rows()), "ad");
  f.set("g", ["m"]);
  f.clearAll();
  assert.equal(f.any(), false);
  assert.equal(uids(f.rows()), "abcd");
  assert.equal(n, 5);
  assert.equal(f.version, 5);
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
  g.restore({ ...saved, picks: { ...saved.picks, gone: ["x"] } }, (id) => (id === "g" ? ["f"] : id === "c" ? ["x", "y"] : undefined));
  assert.deepEqual(g.picked("g"), ["f"]);
  assert.deepEqual(g.picked("c"), ["x"]);
  assert.deepEqual(g.active(), ["g", "c"]);
});

test("the filter bar's order: the latest picked first; removing an answer keeps its place; reloads keep it", () => {
  const f = make();
  f.set("g", ["f"]);
  f.set("c", ["x"]);
  assert.deepEqual(f.recent(), ["c", "g"]);
  f.setArea({ s: 0, w: 0, n: 2, e: 2 });
  assert.deepEqual(f.recent(), ["area", "c", "g"]);
  f.toggle("g", "m"); // a new answer on an older filter brings it to the front
  assert.deepEqual(f.recent(), ["g", "area", "c"]);
  f.toggle("c", "y");
  f.toggle("c", "y"); // ...but taking one away leaves it in place
  f.toggle("g", "f");
  assert.deepEqual(f.recent(), ["c", "g", "area"]);
  const g = make();
  g.restore(f.snapshot(), () => ["f", "m", "x", "y"]);
  assert.deepEqual(g.recent(), ["c", "g", "area"]);
  g.set("g", ["f", "m"]);
  assert.deepEqual(g.recent(), ["g", "c", "area"]);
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
    // Written answers from three in four, and "Other" needs from one in five.
    if (i % 4 !== 3) a.why = `reason ${i}`;
    if (i % 5 === 0) a.needs_other = `other ${i}`;
    const day = 1 + Math.floor(r() * 9);
    return {
      uid: `u${i}`, v: 1, lang: "en", e: r() > 0.5 ? pick(["Amina", "Baraka"]) : null, started: `2026-03-0${day}T10:00:00Z`, finished: null, received: `2026-03-0${day}T10:30:00Z`,
      complete: r() > 0.3, lat: r() > 0.3 ? -1 + r() : null, lng: r() > 0.3 ? 36 + r() : null, a, l: r() > 0.5 ? "Radio" : null, by: pick(["respondent", "enumerator", null]), geo: null, place: null,
    };
  });
  return {
    ratingRanges: {}, form: { id: "t", title: "Test", mode: "both", status: "published" }, definition: def, version: 1, allVersions: false, versions: [], test: false,
    counts: { total: n, refused: 0, complete: 0 }, responses, links: ["Radio"], enumerators: [], targets: null, models: [], analysis: null,
    themes: {
      why: theme([["Some", (i) => i % 3 === 0], ["More", (i) => i % 3 === 1 && i % 2 === 0]], responses),
      needs_other: theme([["Transport", (i) => i % 10 === 0]], responses),
    },
  };
}
function theme(list: [string, (i: number) => boolean][], responses: ResponseRow[]): AiThemesReply {
  return {
    question: "q", other: false, total: responses.length, grouped: responses.length, cached: false, note: null, savedAt: "2026-03-10T00:00:00Z",
    themes: list.map(([name, inIt]) => ({ name, description: `About ${name}`, examples: [], uids: responses.filter((_, i) => inIt(i)).map((x) => x.uid) })),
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
  const a = dash.area;
  return dash.rows.filter((d) =>
    (!a || (d.r.lat != null && d.r.lng != null && d.r.lat >= a.s && d.r.lat <= a.n && d.r.lng >= a.w && d.r.lng <= a.e))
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
    assert.ok(filterable.some((e) => e.kind === "themes"), "theme charts filter like the rest");
    checkAll(dash, "no filters");
    for (let step = 0; step < 150; step++) {
      const x = r();
      const e = filterable[Math.floor(r() * filterable.length)] as Entry;
      const k = e.keys[Math.floor(r() * e.keys.length)] as Key;
      if (x < 0.55) dash.toggle(e, k);
      else if (x < 0.7) dash.setFilters(e, e.keys.filter(() => r() > 0.6));
      else if (x < 0.8) dash.clear(e);
      else if (x < 0.92) dash.setArea(r() > 0.4 ? { s: -1, w: 36, n: -1 + r(), e: 36 + r() } : null);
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
  a.toggle(a.entry("themes:why") as Entry, "Some");
  const b = new Dashboard(data(5, 90));
  b.restore(a.snapshot());
  assert.deepEqual(b.selected(b.entry("q:gender") as Entry), ["f"]);
  assert.deepEqual(b.selected(b.entry("q:needs") as Entry), ["water", "food"]);
  assert.deepEqual(b.selected(b.entry("themes:why") as Entry), ["Some"]);
  checkAll(b, "restored");
  // Themes made again without that theme (or not there at all) drop its filter.
  const c = new Dashboard({ ...data(5, 90), themes: {} });
  c.restore(a.snapshot());
  assert.equal(c.entry("themes:why"), undefined);
  assert.equal(c.filteredEntries().length, 2);
});

test("bars keep their places while filtering", () => {
  const dash = new Dashboard(data(7, 120));
  const needs = dash.entry("q:needs") as Entry, before = [...needs.keys];
  dash.toggle(dash.entry("q:gender") as Entry, "m");
  assert.deepEqual(dash.counts(needs).groups.map((g) => g.key), before);
});

// ---------- AI themes: a chart like any question ----------
test("a grouped written question is one themes chart; \"Other\" themes sit in their question's card", () => {
  const D = data(11, 120), dash = new Dashboard(D);
  const ids = dash.bySection("questions").map((e) => e.id);
  assert.ok(!ids.includes("q:why"), "the written question's card is its themes chart");
  assert.equal(ids[ids.indexOf("q:needs") + 1], "themes:needs_other");
  assert.equal(dash.entry("themes:needs_other")?.within, "q:needs");
  assert.equal(dash.entry("themes:why")?.within, undefined);
  assert.equal(dash.entry("themes:why")?.title, "Why", "titled with the question itself");
  const t = dash.entry("themes:why") as Entry;
  assert.deepEqual(t.keys, ["Some", "More", NOT_THEMED]);
  assert.ok(t.views.includes("pie") && t.views.includes("table"));
  const writers = D.responses.filter((x) => typeof x.a.why === "string");
  const c = dash.counts(t);
  assert.equal(c.base, writers.length);
  assert.equal(c.groups.reduce((n, g) => n + g.value, 0), writers.length, "each writer in exactly one group");
  assert.equal(c.groups[0]?.value, writers.filter((x) => Number(x.uid.slice(1)) % 3 === 0).length);
  // Picking a theme filters every other chart to its people.
  dash.toggle(t, "More");
  assert.ok(dash.filtered().every((d) => Number(d.r.uid.slice(1)) % 6 === 4)); // "More" is i % 3 === 1 and even
  assert.ok(dash.filtered().length > 0);
  checkAll(dash, "theme picked");
  // "Other" themes count only those who wrote an "Other" answer.
  const o = dash.entry("themes:needs_other") as Entry;
  assert.equal(dash.counts(o).base, dash.rowsExcept(o).filter((d) => typeof d.r.a.needs_other === "string").length);
  assert.match(o.title, /Other/);
  // The answers under the chart follow the filters: a picked theme shows its answers.
  dash.clearAll();
  dash.toggle(t, "Some");
  assert.ok(dash.written("why").length > 0 && dash.written("why").every((d) => Number(d.r.uid.slice(1)) % 3 === 0));
  // Without themes, the written question is a card of answers.
  assert.equal(new Dashboard({ ...D, themes: {} }).entry("q:why")?.kind, "quotes");
});

test("theme names are made unique, and a grouping for a question that can't have one is ignored", () => {
  const D = data(3, 30);
  const g = themeGroups(D.definition, {
    why: theme([["Same", (i) => i < 3], ["Same", (i) => i >= 3 && i < 6]], D.responses),
    gender_other: theme([["X", () => true]], D.responses), // gender has no "Other" box
    age: theme([["X", () => true]], D.responses), // not a written question
  });
  assert.deepEqual(g.map((x) => x.key), ["why"]);
  assert.deepEqual(g[0]?.names, ["Same", "Same (2)"]);
});

test("themes can be the breakdown, and theme charts break down by any question", () => {
  const dash = new Dashboard(data(13, 200)), vars = buildVars(dash);
  const tv = vars.find((v) => v.id === "themes:why");
  assert.ok(tv);
  assert.deepEqual(tv.order, ["Some", "More"]);
  const one = dash.rows.find((d) => typeof d.r.a.why === "string" && Number(d.r.uid.slice(1)) % 3 === 2);
  assert.equal(tv.get((one as (typeof dash.rows)[number]).r), null, "people in no theme are left out of tests");
  // Gender by theme: groups are the themes, rows are gender's answers, each column adds to 100%.
  const gender = dash.entry("q:gender") as Entry, gv = vars.find((v) => v.id === "gender");
  const x = crosstab(gender, dash.rowsExcept(gender), tv, gv);
  assert.ok(x);
  assert.deepEqual(x.head.map((h) => h.g), ["Some", "More"]);
  for (let i = 0; i < x.head.length; i++) {
    const sum = x.rows.reduce((n, r) => n + parseInt(r.cells[i]?.text ?? "0", 10), 0);
    assert.ok(Math.abs(sum - 100) <= 2, `column ${i} adds to about 100 (${sum})`);
  }
  assert.ok(x.verdict, "a chi-square test between gender and theme");
  // The theme chart by gender: rows are the themes (and "Not in a theme"), groups the genders.
  const t = dash.entry("themes:why") as Entry;
  const y = crosstab(t, dash.rowsExcept(t), gv as NonNullable<typeof gv>, tv);
  assert.ok(y);
  assert.deepEqual(y.rows.map((r) => r.label), ["Some", "More", "Not in a theme"]);
  assert.equal(y.head.reduce((n, h) => n + h.n, 0), dash.rowsExcept(t).filter((d) => typeof d.r.a.why === "string" && d.r.a.gender).length);
  // Nothing to break a chart down by itself.
  assert.equal(crosstab(t, dash.rowsExcept(t), tv, tv), null);
});

test("downloads carry each person's theme after the answer it groups", () => {
  const D = data(17, 20), dash = new Dashboard(D);
  const lines = toCsv(D.definition, dash.rows.map((d) => d.r), dash.themes).replace(/^\uFEFF/, "").split("\r\n");
  const head = (lines[0] ?? "").split(",");
  assert.equal(head[head.indexOf("why") + 1], "why_theme");
  assert.equal(head[head.indexOf("needs_other") + 1], "needs_other_theme");
  const col = head.indexOf("why_theme"), row = (uid: string): string[] => (lines.find((l) => l.startsWith(`${uid},`)) ?? "").split(",");
  assert.equal(row("u0")[col], "Some");
  assert.equal(row("u2")[col], "Not in a theme");
  assert.equal(row("u3")[col], "", "wrote nothing");
  assert.ok(questionColumns(D.definition, dash.themes).some(([c]) => c === "needs_other_theme"));
  assert.ok(!toCsv(D.definition, dash.rows.map((d) => d.r)).includes("why_theme"), "no themes, no theme columns");
});
