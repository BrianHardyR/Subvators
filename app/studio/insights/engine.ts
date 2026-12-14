// The dashboard's state for one load of a form's answers: crossfilter holds the answers, each chart's
// filters live here (so they stay on while moving between sections), and every change is recounted
// from the raw answers by a second route that doesn't use crossfilter (see check()).
// Charts are drawn by the cards on screen; they read and change filters only through this object.
import { dayLabel, daysBetween, localDay } from "./dates.js";
import crossfilter from "crossfilter2";
import { shallowRef } from "vue";
import { bin, range } from "d3";
import type { FormDefinition, Question } from "@shared/form.js";
import type { InsightsData, ResponseRow } from "@shared/api/insights.js";
import { redrawAll, type BarChartT, type PieChartT, type RowChartT } from "./charts.js";
import { answerLabels, answerOrder, keepsOrder, tr, type Key } from "./labels.js";

export type Row = { i: number; r: ResponseRow; day: string; e: string; done: string; lang: string };
export type View = "bars" | "pie" | "stack" | "groups" | "summary" | "total" | "table";
export type Section = "collection" | "questions";
type Dim = crossfilter.Dimension<Row, Key>;
type Grouping = { key: Key; value: number };
type Group = { all(): readonly Grouping[] };
type Chart = RowChartT | BarChartT | PieChartT;

export type Entry = {
  /** Stable across reloads: "q:<question>", "row:<name>" or "day". */
  id: string;
  kind: "answers" | "score" | "number" | "row" | "day" | "quotes";
  section: Section;
  title: string;
  sub: string;
  /** A layout hint for the collection grid ("t-day"). */
  tile?: string;
  q?: Question;
  dim?: Dim;
  group?: Group;
  base: () => number;
  labels: Record<string, string>;
  /** The order bars are drawn in, or null to sort by count. */
  order: Key[] | null;
  keysOf: (d: Row) => Key | Key[];
  answered: (d: Row) => boolean;
  numberOf?: (d: Row) => number;
  meanCheck?: () => { s: number; n: number };
  views: View[];
  /** Pie and stacked views: the answers that make the whole, and whether they are ordered. */
  whole?: { order: Key[]; ordinal: boolean };
  extra?: () => string;
  days?: string[];
  /** A rating whose range changed between versions. */
  mixedNote?: string;
  /** The question offers "Other" with a box to type in. */
  others?: boolean;
  chartType: "row" | "bar" | "none";
  filters: Key[];
  problems: string[];
};
export type MapArea = { s: number; w: number; n: number; e: number };
export type ThemeFilter = { id: string; name: string; uids: Set<string> };
export type Snapshot = { filters: Record<string, Key[]>; theme: ThemeFilter | null; area: MapArea | null };

let made = 0;

export class Dashboard {
  readonly D: InsightsData;
  readonly def: FormDefinition;
  /** dc.js chart group, so each load redraws only its own charts. */
  readonly chartGroup = `ins-${++made}`;
  readonly rows: Row[];
  readonly entries: Entry[] = [];
  /** Bumped after every change; components read it to update. */
  readonly tick = shallowRef(0);
  theme: ThemeFilter | null = null;
  area: MapArea | null = null;
  /** The last recount's problems: [] when every chart matches. */
  failures: { chart: string; problems: string[] }[] = [];
  runs = 0;
  private ndx: crossfilter.Crossfilter<Row>;
  private everyone: crossfilter.GroupAll<Row, number>;
  private themeDim: crossfilter.Dimension<Row, string>;
  private mapDim: crossfilter.Dimension<Row, number>;
  private charts = new Map<Entry, Set<Chart>>();
  private muted = false;
  private pending = false;

  constructor(D: InsightsData) {
    this.D = D;
    this.def = D.definition;
    this.rows = D.responses.map((r, i) => ({ i, r, day: localDay(r.started || r.received), e: r.e || "(no enumerator)", done: r.complete ? "Finished" : "Stopped early", lang: r.lang }));
    this.ndx = crossfilter(this.rows);
    this.everyone = this.ndx.groupAll<number>().reduceCount();
    this.themeDim = this.ndx.dimension((d) => d.r.uid);
    this.mapDim = this.ndx.dimension((d) => d.i);
    if (this.rows.length) { this.buildCollection(); this.buildQuestions(); }
    this.check();
  }

  // ---------- reading ----------
  get size(): number { return this.ndx.size(); }
  get shown(): number { return this.everyone.value(); }
  filtered(): Row[] { return this.ndx.allFiltered(); }
  label(t: Record<string, string> | undefined): string { return tr(this.def, t); }
  bySection(s: Section): Entry[] { return this.entries.filter((e) => e.section === s); }
  entry(id: string): Entry | undefined { return this.entries.find((e) => e.id === id); }
  anyFilter(): boolean { return Boolean(this.theme || this.area || this.entries.some((e) => e.filters.length)); }

  /** Rows that pass every filter except `skip`'s own ("theme" skips the theme filter). */
  rowsExcept(skip: Entry | "theme" | null): Row[] {
    const active = this.entries.filter((e) => e !== skip && e.filters.length);
    return this.rows.filter((d) => {
      if (this.area && !(d.r.lat != null && d.r.lng != null && inArea(this.area, d.r.lat, d.r.lng))) return false;
      if (this.theme && skip !== "theme" && !this.theme.uids.has(d.r.uid)) return false;
      return active.every((e) => keyPass(e, d));
    });
  }

  // ---------- changing filters ----------
  toggle(entry: Entry, key: Key): void {
    const at = entry.filters.indexOf(key);
    this.setFilters(entry, at >= 0 ? entry.filters.filter((k) => k !== key) : [...entry.filters, key]);
  }
  setFilters(entry: Entry, keys: Key[]): void {
    entry.filters = keys;
    this.applyDim(entry);
    this.syncCharts(entry);
    this.changed(true);
  }
  setTheme(t: { id: string; name: string; uids: string[] } | null): void {
    if (!t || this.theme?.id === t.id) { this.theme = null; this.themeDim.filterAll(); }
    else { const uids = new Set(t.uids); this.theme = { id: t.id, name: t.name, uids }; this.themeDim.filterFunction((u) => uids.has(u)); }
    this.changed(true);
  }
  setArea(a: MapArea | null): void {
    this.area = a;
    if (!a) this.mapDim.filterAll();
    else this.mapDim.filterFunction((i) => { const r = this.rows[i]?.r; return r?.lat != null && r.lng != null && inArea(a, r.lat, r.lng); });
    this.changed(true);
  }
  clearAll(): void {
    for (const e of this.entries) if (e.filters.length) { e.filters = []; this.applyDim(e); this.syncCharts(e); }
    this.theme = null; this.themeDim.filterAll();
    this.area = null; this.mapDim.filterAll();
    this.changed(true);
  }

  snapshot(): Snapshot {
    return { filters: Object.fromEntries(this.entries.filter((e) => e.filters.length).map((e) => [e.id, [...e.filters]])), theme: this.theme, area: this.area };
  }
  /** Puts back filters from an earlier load of the same answers (live updates bring new answers in). */
  restore(s: Snapshot): void {
    for (const [id, keys] of Object.entries(s.filters)) { const e = this.entry(id); if (e) { e.filters = keys; this.applyDim(e); } }
    // A theme filter stays only while that theme is still there (themes can be worked out again), with its current people.
    const at = s.theme ? s.theme.id.lastIndexOf(":") : -1;
    const now = s.theme ? this.D.themes[s.theme.id.slice(0, at)]?.themes[Number(s.theme.id.slice(at + 1))] : undefined;
    if (s.theme && now && now.name === s.theme.name) {
      const uids = new Set(now.uids);
      this.theme = { id: s.theme.id, name: now.name, uids };
      this.themeDim.filterFunction((u) => uids.has(u as string));
    }
    if (s.area) this.setArea(s.area); else this.changed(false);
  }

  // ---------- charts on screen ----------
  /** A card's dc.js chart: its clicks change this entry's filters, and it shows them. */
  attach(entry: Entry, chart: Chart): void {
    chart.filterHandler((_dim, filters) => {
      if (this.muted) return filters;
      entry.filters = [...filters];
      this.applyDim(entry);
      // dc redraws the group itself after a click; the rest of the page follows on the next tick.
      if (!this.pending) { this.pending = true; queueMicrotask(() => { this.pending = false; this.syncCharts(entry); this.changed(false); }); }
      return filters;
    });
    let set = this.charts.get(entry);
    if (!set) this.charts.set(entry, (set = new Set()));
    set.add(chart);
    this.show(chart, entry.filters);
  }
  detach(entry: Entry, chart: Chart): void { this.charts.get(entry)?.delete(chart); }
  redraw(): void { redrawAll(this.chartGroup); }

  private show(chart: Chart, keys: Key[]): void {
    this.muted = true;
    try { chart.filter(null); if (keys.length) chart.filter([[...keys]]); } finally { this.muted = false; }
  }
  private syncCharts(entry: Entry): void {
    for (const c of this.charts.get(entry) ?? []) {
      const now = c.filters();
      if (now.length !== entry.filters.length || now.some((k) => !entry.filters.includes(k))) this.show(c, entry.filters);
    }
  }
  private applyDim(entry: Entry): void {
    if (!entry.dim) return;
    const keys = entry.filters;
    if (!keys.length) entry.dim.filterAll();
    else entry.dim.filterFunction((k) => keys.includes(k as Key));
  }
  private changed(redraw: boolean): void {
    if (redraw) this.redraw();
    this.check();
    this.tick.value++;
  }

  // ---------- checking the figures while in use ----------
  // After every change, each chart's numbers are recounted straight from the raw answers, by a route that
  // doesn't use crossfilter: which rows pass every filter except the chart's own, then which answers they
  // gave. A chart that disagrees says so on its card (and in the console).
  private check(): void {
    this.runs++;
    this.failures = [];
    const total = this.rowsExcept(null).length;
    if (total !== this.shown) this.failures.push({ chart: "Respondent count", problems: [`shown ${this.shown}, recount ${total}`] });
    for (const e of this.entries) {
      if (!e.group) continue;
      e.problems = checkEntry(this, e);
      if (e.problems.length) this.failures.push({ chart: e.title, problems: e.problems });
    }
    if (this.failures.length) console.error("Insights figures didn't match a recount:", this.failures);
    window.SVChecks = { runs: this.runs, charts: this.entries.filter((e) => e.group).length, failures: this.failures };
  }

  // ---------- building the charts' data ----------
  private dim(fn: (d: Row) => Key | Key[], multi = false): Dim {
    return this.ndx.dimension(fn as (d: Row) => Key, multi);
  }
  private add(e: Omit<Entry, "filters" | "problems">): Entry {
    const entry: Entry = { ...e, filters: [], problems: [] };
    this.entries.push(entry);
    return entry;
  }

  private buildCollection(): void {
    const { D, rows, def } = this;
    if (new Set(rows.map((x) => x.day)).size > 1) this.addDays();
    const mode = D.form.mode;
    if (mode === "interviewer") this.addRow("e", "Interviews by enumerator", "Who sent them", (d) => d.e);
    else {
      // Where answers came from: the tracked link a respondent used, or the enumerator's code.
      const linkOf = (d: Row): string => (d.r.e ? `${d.r.e} (enumerator)` : d.r.by === "enumerator" ? "Enumerator" : d.r.l || "Main link");
      if (new Set(rows.map(linkOf)).size > 1 || D.links.length) {
        this.addRow("link", "Link", mode === "both" ? "Answers by the link they came through, and enumerators' interviews by code" : "Answers by the link they came through", linkOf);
      }
      if (mode === "both") this.addRow("by", "Filled in by", "Respondents on their own phones, or enumerators", (d) => (d.r.by === "enumerator" ? "Enumerator" : d.r.by === "respondent" ? "Respondent" : "Not recorded"));
    }
    if (rows.some((x) => x.r.place)) {
      const countries = new Set(rows.map((x) => x.r.place?.country).filter(Boolean));
      let names: Intl.DisplayNames | null = null;
      try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch { /* older browsers: codes */ }
      const countryName = (c: string): string => { try { return names?.of(c) || c; } catch { return c; } };
      this.addRow("place", "Sent from", "The town, from the phone's network when the answers were sent. It can be wrong: networks often route through a big city, and answers saved offline are placed where they were sent.", (d) => {
        const p = d.r.place;
        if (!p) return "Not known";
        const town = p.city || p.region || (p.country ? countryName(p.country) : "Not known");
        return countries.size > 1 && p.country && (p.city || p.region) ? `${town}, ${countryName(p.country)}` : town;
      });
    }
    this.addRow("done", "Finished or stopped early", "Interviews stopped early still count for the questions they reached", (d) => d.done);
    if (def.languages.length > 1) this.addRow("lang", "Interview language", "", (d) => def.languageNames?.[d.lang] || d.lang);
  }

  private addRow(key: string, title: string, sub: string, fn: (d: Row) => string): Entry {
    const dim = this.dim(fn);
    const base = dim.groupAll<number>().reduceCount();
    const group = dim.group<Key, number>().reduceCount();
    const keys = group.all().map((g) => g.key);
    const whole = keys.length >= 2 && keys.length <= 8 ? keys : null;
    return this.add({
      id: `row:${key}`, kind: "row", section: "collection", title, sub, dim, group, base: () => base.value(), labels: {}, order: null,
      keysOf: fn, answered: () => true, chartType: "row",
      views: ["bars", ...(whole ? (["pie", "stack"] as View[]) : []), "table"],
      ...(whole ? { whole: { order: whole, ordinal: false } } : {}),
    });
  }

  private addDays(): void {
    const dim = this.dim((d) => d.day);
    const ks = dim.group<Key, number>().all().map((g) => String(g.key)).filter(Boolean).sort();
    const days = daysBetween(ks[0] ?? "", ks.at(-1) ?? "");
    const base = dim.groupAll<number>().reduceCount();
    const labels: Record<string, string> = {};
    for (const d of days) labels[d] = dayLabel(d);
    this.add({
      id: "day", kind: "day", section: "collection", title: "Interviews per day", sub: "By the day the interview started; click days to filter", tile: "t-day",
      dim, group: fixedGroup(dim.group<Key, number>().reduceCount(), days), base: () => base.value(), labels, order: days, days,
      keysOf: (d) => d.day, answered: () => true, chartType: "bar", views: ["bars", "total", "table"],
    });
  }

  private buildQuestions(): void {
    this.def.questions.forEach((q, i) => {
      const tag = `Q${i + 1}`;
      if (q.type === "consent") return; // only consenting interviews are analysed; refusals are counted under progress
      if (q.type === "text") return this.addQuotes(q, tag);
      if (q.type === "number") return this.addNumber(q, tag);
      if (q.type === "score") return this.addScore(q, tag);
      this.addAnswers(q, tag);
    });
  }

  private addAnswers(q: Question, tag: string): void {
    const multi = q.type === "many";
    const labels = answerLabels(this.def, q), order = answerOrder(q);
    const keysOf = (d: Row): Key | Key[] => { const a = d.r.a[q.id]; return multi ? (Array.isArray(a) ? a : []) : a == null || a === "" ? "__none" : (a as Key); };
    const answered = (d: Row): boolean => { const a = d.r.a[q.id]; return multi ? Array.isArray(a) && a.length > 0 : a != null && a !== ""; };
    const dim = this.dim(keysOf, multi);
    let base: () => number;
    if (multi) {
      // Each respondent counts once, even when they chose several answers.
      type Seen = { n: number; seen: Record<string, number> };
      const g = dim.groupAll<Seen>().reduce(
        (p, d) => { if (!answered(d)) return p; const k = d.r.uid; p.seen[k] = (p.seen[k] ?? 0) + 1; if (p.seen[k] === 1) p.n++; return p; },
        (p, d) => { if (!answered(d)) return p; const k = d.r.uid; p.seen[k] = (p.seen[k] ?? 0) - 1; if (p.seen[k] === 0) { p.n--; delete p.seen[k]; } return p; },
        () => ({ n: 0, seen: {} }),
      );
      base = () => g.value().n;
    } else {
      const g = dim.groupAll<number>().reduceSum((d) => (answered(d) ? 1 : 0));
      base = () => g.value();
    }
    const whole = !multi && order.length >= 2 && order.length <= 8;
    this.add({
      id: `q:${q.id}`, kind: "answers", section: "questions", q, title: this.label(q.text),
      sub: `${tag} · ${multi ? "several answers allowed; percentages can add up to more than 100%" : q.type === "scale" ? "scale" : "one answer"}`,
      dim, group: fixedGroup(dim.group<Key, number>().reduceCount(), order), base, labels, order: keepsOrder(q) ? order : null,
      keysOf, answered, chartType: "row", others: Boolean(q.other),
      views: ["bars", ...(whole ? (["pie", "stack"] as View[]) : []), "table"],
      ...(whole ? { whole: { order, ordinal: q.type === "scale" || q.role === "age" } } : {}),
    });
  }

  private addScore(q: Question, tag: string): void {
    // A rating runs from its own min to max (0 to 10 on older forms).
    const qlo = Number.isInteger(q.min) ? (q.min as number) : 0, qhi = Number.isInteger(q.max) ? (q.max as number) : 10;
    let lo = qlo, hi = qhi;
    // With all versions together, an older version may have used another range: show every number answered.
    for (const r of this.D.responses) { const a = r.a[q.id]; if (typeof a === "number" && Number.isInteger(a)) { lo = Math.min(lo, a); hi = Math.max(hi, a); } }
    const keys = range(lo, hi + 1);
    const num = (d: Row): number | null => { const a = d.r.a[q.id]; return typeof a === "number" ? a : null; };
    const dim = this.dim((d) => num(d) ?? -1);
    const base = dim.groupAll<number>().reduceSum((d) => (num(d) == null ? 0 : 1));
    type Mean = { s: number; n: number };
    const mean = dim.groupAll<Mean>().reduce((p, d) => { const a = num(d); if (a != null) { p.s += a; p.n++; } return p; }, (p, d) => { const a = num(d); if (a != null) { p.s -= a; p.n--; } return p; }, () => ({ s: 0, n: 0 }));
    // The range changed between versions (all versions shown together): the numbers don't share a scale.
    const mixed = this.D.allVersions ? this.D.ratingRanges[q.id] : undefined;
    const labels: Record<string, string> = {};
    for (const k of keys) labels[k] = String(k);
    this.add({
      id: `q:${q.id}`, kind: "score", section: "questions", q, title: this.label(q.text), sub: `${tag} · rating from ${qlo} to ${qhi}; click a number to filter`,
      ...(mixed ? { mixedNote: `This rating's range changed (${Object.entries(mixed).map(([v, r]) => `version ${v} ${r[0]} to ${r[1]}`).join(", ")}), so a number doesn't mean the same in every version and no average is shown. Pick one version above to compare like with like.` } : {}),
      dim, group: fixedGroup(dim.group<Key, number>().reduceCount(), keys), base: () => base.value(), labels, order: keys,
      keysOf: (d) => num(d) ?? -1, answered: (d) => num(d) != null, numberOf: (d) => num(d) ?? NaN, meanCheck: () => mean.value(),
      extra: () => { const m = mean.value(); return m.n && !mixed ? `Average ${(m.s / m.n).toFixed(1)} on ${qlo} to ${qhi}` : ""; },
      chartType: "bar",
      // Groups (0-6 / 7-8 / 9-10 and the net score) are a 0-10 convention; other ranges get Summary instead.
      views: ["bars", ...(mixed ? [] : lo === 0 && hi === 10 ? (["groups"] as View[]) : (["summary"] as View[])), "table"],
    });
  }

  private addNumber(q: Question, tag: string): void {
    const vals = this.D.responses.map((r) => r.a[q.id]).filter((v): v is number => typeof v === "number");
    const title = this.label(q.text), sub = `${tag} · number`;
    if (!vals.length) {
      this.add({ id: `q:${q.id}`, kind: "number", section: "questions", q, title, sub, base: () => 0, labels: {}, order: [], keysOf: () => -Infinity, answered: () => false, chartType: "none", views: [] });
      return;
    }
    const bins = bin().thresholds(Math.min(10, new Set(vals).size))(vals);
    const keys = bins.map((b) => b.x0 ?? 0);
    const labels: Record<string, string> = {};
    bins.forEach((b, i) => { const x0 = b.x0 ?? 0, x1 = b.x1 ?? x0; labels[x0] = i === bins.length - 1 || x1 === x0 ? `${x0}+` : `${x0}–${x1 - (Number.isInteger(x1) ? 1 : 0)}`; });
    const binOf = (v: number): number => { for (let i = bins.length - 1; i >= 0; i--) if (v >= (bins[i]?.x0 ?? 0)) return bins[i]?.x0 ?? 0; return keys[0] ?? 0; };
    const num = (d: Row): number | null => { const a = d.r.a[q.id]; return typeof a === "number" ? a : null; };
    const keyOf = (d: Row): Key => { const a = num(d); return a == null ? -Infinity : binOf(a); };
    const dim = this.dim(keyOf);
    const base = dim.groupAll<number>().reduceSum((d) => (num(d) == null ? 0 : 1));
    this.add({
      id: `q:${q.id}`, kind: "number", section: "questions", q, title, sub,
      dim, group: fixedGroup(dim.group<Key, number>().reduceCount(), keys), base: () => base.value(), labels, order: keys,
      keysOf: keyOf, answered: (d) => num(d) != null, numberOf: (d) => num(d) ?? NaN, chartType: "row", views: ["bars", "summary", "table"],
    });
  }

  private addQuotes(q: Question, tag: string): void {
    this.add({
      id: `q:${q.id}`, kind: "quotes", section: "questions", q, title: this.label(q.text), sub: `${tag} · written answers from the respondents matching your filters`,
      base: () => 0, labels: {}, order: null, keysOf: () => "", answered: () => false, chartType: "none", views: [],
    });
  }
}

/** A group with a fixed list of keys: answers nobody chose still show as 0, and "no answer" is left out. */
function fixedGroup(group: crossfilter.Group<Row, Key, number>, keys: Key[]): Group {
  return { all: () => { const m = new Map<Key, number>(); for (const g of group.all()) m.set(g.key, g.value); return keys.map((k) => ({ key: k, value: m.get(k) ?? 0 })); } };
}
const inArea = (a: MapArea, lat: number, lng: number): boolean => lat >= a.s && lat <= a.n && lng >= a.w && lng <= a.e;
function keyPass(e: Entry, d: Row): boolean {
  if (!e.filters.length) return true;
  const k = e.keysOf(d);
  return Array.isArray(k) ? k.some((x) => e.filters.includes(x)) : e.filters.includes(k);
}
function checkEntry(dash: Dashboard, entry: Entry): string[] {
  const rows = dash.rowsExcept(entry).filter(entry.answered);
  const want = new Map<string, number>();
  for (const d of rows) { const k = entry.keysOf(d); for (const x of Array.isArray(k) ? k : [k]) want.set(String(x), (want.get(String(x)) ?? 0) + 1); }
  const problems: string[] = [];
  const name = (k: Key | string): string => entry.labels[k] ?? String(k);
  if (rows.length !== entry.base()) problems.push(`base ${entry.base()}, recount ${rows.length}`);
  const seen = new Set<string>();
  for (const g of entry.group?.all() ?? []) {
    seen.add(String(g.key));
    if ((want.get(String(g.key)) ?? 0) !== g.value) problems.push(`${name(g.key)}: shown ${g.value}, recount ${want.get(String(g.key)) ?? 0}`);
  }
  for (const [k, n] of want) if (!seen.has(k)) problems.push(`${name(k)}: ${n} answers not shown`);
  if (entry.meanCheck && entry.numberOf) {
    const m = entry.meanCheck(), vals = rows.map(entry.numberOf);
    const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0, shownMean = m.n ? m.s / m.n : 0;
    if (Math.abs(mean - shownMean) > 1e-9 || m.n !== vals.length) problems.push(`average shown ${shownMean.toFixed(2)}, recount ${mean.toFixed(2)}`);
  }
  return problems;
}

declare global {
  interface Window { SVChecks?: { runs: number; charts: number; failures: { chart: string; problems: string[] }[] } }
}
