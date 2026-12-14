// One load of a form's answers, read for the dashboard: the rows, one entry per chart (what it counts
// and how it can be shown; saved AI themes are charts like any question), and the filters (filters.ts), which are kept in one place only. Charts are
// plain views: they read counts from here and change filters through here, nothing else.
import { dayLabel, daysBetween, localDay } from "./dates.js";
import { shallowRef } from "vue";
import type { FormDefinition, Question } from "../../../shared/form.js";
import type { InsightsData, ResponseRow } from "../../../shared/api/insights.js";
import { AREA, Filters, tally, type Area, type Count, type Saved } from "./filters.js";
import { NOT_THEMED, NOT_THEMED_LABEL, themeGroups, wrote, type ThemeGroup } from "./themes.js";
import { answerLabels, answerOrder, keepsOrder, tr, type Key } from "./labels.js";
import { bins } from "./scale.js";

export type Row = { i: number; r: ResponseRow; day: string; e: string; done: string; lang: string };
export type View = "bars" | "pie" | "stack" | "groups" | "summary" | "total" | "table";
export type Section = "collection" | "questions";
export type MapArea = Area;
export type Snapshot = Saved;

export type Entry = {
  /** Stable across reloads: "q:<question>", "themes:<question>[_other]", "row:<name>" or "day". */
  id: string;
  kind: "answers" | "score" | "number" | "row" | "day" | "quotes" | "themes";
  section: Section;
  title: string;
  sub: string;
  /** A layout hint for the collection grid ("t-day"). */
  tile?: string;
  q?: Question;
  labels: Record<string, string>;
  /** Every answer the chart shows, in the order it draws them (answers nobody gave show as 0). */
  keys: Key[];
  keysOf: (d: Row) => Key | Key[];
  answered: (d: Row) => boolean;
  numberOf?: (d: Row) => number;
  views: View[];
  /** Pie and stacked views: the answers that make the whole, and whether they are ordered. */
  whole?: { order: Key[]; ordinal: boolean };
  /** A line after the base, worked out from the answered rows the chart counts. */
  extra?: (answered: Row[]) => string;
  days?: string[];
  /** A rating whose range changed between versions. */
  mixedNote?: string;
  /** The question offers "Other" with a box to type in. */
  others?: boolean;
  /** The id of the matching variable for breakdowns and tests (analysis.ts), when there is one. */
  varId?: string;
  /** A theme chart's grouping: what each theme means, and the question it came from. */
  themes?: ThemeGroup;
  /** Drawn inside another entry's card (its id), not as a card of its own: "Other" themes sit in their question's card. */
  within?: string;
  /** Bars across ("row"), columns ("bar"), or nothing to draw. */
  chart: "row" | "bar" | "none";
};
export type Counts = { base: number; groups: Count[] };
type Skip = Entry | "area" | null;

let made = 0;

export class Dashboard {
  readonly D: InsightsData;
  readonly def: FormDefinition;
  /** Different for every load, so the sections redraw for new answers. */
  readonly id = ++made;
  readonly rows: Row[];
  readonly entries: Entry[] = [];
  /** The saved AI theme groupings for these answers, in question order. */
  readonly themes: ThemeGroup[];
  /** Bumped after every filter change; components read it to update. */
  readonly tick = shallowRef(0);
  private readonly f: Filters<Row>;
  private counted = new Map<string, Counts>();

  constructor(D: InsightsData) {
    this.D = D;
    this.def = D.definition;
    this.themes = themeGroups(this.def, D.themes);
    this.rows = D.responses.map((r, i) => ({ i, r, day: localDay(r.started || r.received), e: r.e || "(no enumerator)", done: r.complete ? "Finished" : "Stopped early", lang: r.lang }));
    this.f = new Filters<Row>(this.rows, (d) => (d.r.lat != null && d.r.lng != null ? [d.r.lat, d.r.lng] : null), () => {
      this.counted.clear();
      this.tick.value++;
    });
    if (this.rows.length) { this.buildCollection(); this.buildQuestions(); }
  }

  // ---------- reading ----------
  get size(): number { return this.rows.length; }
  get shown(): number { return this.f.rows().length; }
  get area(): Area | null { return this.f.area; }
  /** Rows passing every filter. */
  filtered(): Row[] { return this.f.rows(); }
  /** Rows passing every filter with a written answer in `field` (a question id, or "<id>_other"). */
  written(field: string): Row[] { return this.f.rows().filter((d) => { const a = d.r.a[field]; return typeof a === "string" && a.trim() !== ""; }); }
  /** Rows passing every filter except `skip`'s own ("area" skips the map area). */
  rowsExcept(skip: Skip): Row[] { return this.f.rows(skip === null ? null : skip === "area" ? AREA : skip.id); }
  /** The rows a chart counts: every filter except its own, answered. */
  answeredRows(e: Entry): Row[] { return this.rowsExcept(e).filter(e.answered); }
  /** A chart's base and its count for each answer. */
  counts(e: Entry): Counts {
    let c = this.counted.get(e.id);
    if (!c) { const rows = this.answeredRows(e); c = { base: rows.length, groups: tally(rows, e.keysOf, e.keys) }; this.counted.set(e.id, c); }
    return c;
  }
  selected(e: Entry): readonly Key[] { return this.f.picked(e.id); }
  isOn(e: Entry, k: Key): boolean { return this.f.isOn(e.id, k); }
  label(t: Record<string, string> | undefined): string { return tr(this.def, t); }
  bySection(s: Section): Entry[] { return this.entries.filter((e) => e.section === s); }
  entry(id: string): Entry | undefined { return this.entries.find((e) => e.id === id); }
  anyFilter(): boolean { return this.f.any(); }
  /** The charts with a filter, in page order. */
  filteredEntries(): Entry[] { return this.entries.filter((e) => this.f.picked(e.id).length); }
  /** The filters in force, the most recently changed first: charts, and "area" for the map area. */
  recentFilters(): (Entry | "area")[] {
    return this.f.recent().flatMap((id): (Entry | "area")[] => { if (id === AREA) return ["area"]; const e = this.entry(id); return e ? [e] : []; });
  }

  // ---------- changing filters ----------
  toggle(e: Entry, k: Key): void { this.f.toggle(e.id, k); }
  setFilters(e: Entry, keys: readonly Key[]): void { this.f.set(e.id, keys); }
  clear(e: Entry): void { this.f.clear(e.id); }
  setArea(a: Area | null): void { this.f.setArea(a); }
  clearAll(): void { this.f.clearAll(); }

  snapshot(): Snapshot { return this.f.snapshot(); }
  /**
   * Puts back filters from an earlier load of the same answers (live updates bring new answers in).
   * A picked theme stays while a theme of that name is still there (themes can be made again), with its people as they are now.
   */
  restore(s: Snapshot): void { this.f.restore(s, (id) => this.entry(id)?.keys); }

  // ---------- building the entries ----------
  private add(e: Entry): Entry {
    this.entries.push(e);
    if (e.chart !== "none") this.f.add({ id: e.id, keysOf: e.keysOf });
    return e;
  }
  /** Keys by how many gave them overall (most first), so bars keep their places while filtering. */
  private byTotal(keys: Key[], keysOf: (d: Row) => Key | Key[]): Key[] {
    const n = new Map(tally(this.rows, keysOf, keys).map((c) => [c.key, c.value]));
    return keys.map((k, i) => ({ k, i })).sort((a, b) => (n.get(b.k) ?? 0) - (n.get(a.k) ?? 0) || a.i - b.i).map((x) => x.k);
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
    const keys = this.byTotal([...new Set(this.rows.map(fn))].sort(), fn);
    const whole = keys.length >= 2 && keys.length <= 8 ? keys : null;
    return this.add({
      id: `row:${key}`, kind: "row", section: "collection", title, sub, labels: {}, keys,
      keysOf: fn, answered: () => true, chart: "row",
      views: ["bars", ...(whole ? (["pie", "stack"] as View[]) : []), "table"],
      ...(whole ? { whole: { order: whole, ordinal: false } } : {}),
    });
  }

  private addDays(): void {
    const ks = [...new Set(this.rows.map((d) => d.day))].filter(Boolean).sort();
    const days = daysBetween(ks[0] ?? "", ks.at(-1) ?? "");
    const labels: Record<string, string> = {};
    for (const d of days) labels[d] = dayLabel(d);
    this.add({
      id: "day", kind: "day", section: "collection", title: "Interviews per day", sub: "By the day the interview started; click days to filter", tile: "t-day",
      labels, keys: days, days, keysOf: (d) => d.day, answered: () => true, chart: "bar", views: ["bars", "total", "table"],
    });
  }

  private buildQuestions(): void {
    this.def.questions.forEach((q, i) => {
      const tag = `Q${i + 1}`;
      if (q.type === "consent") return; // only consenting interviews are analysed; refusals are counted under progress
      // A written question grouped into AI themes is one card: the themes chart, with the answers under it.
      const own = this.themes.find((g) => g.q === q && !g.other), other = this.themes.find((g) => g.q === q && g.other);
      if (q.type === "text") { if (own) this.addThemes(own, tag); else this.addQuotes(q, tag); }
      else if (q.type === "number") this.addNumber(q, tag);
      else if (q.type === "score") this.addScore(q, tag);
      else this.addAnswers(q, tag);
      if (other) this.addThemes(other, tag);
    });
  }

  private addAnswers(q: Question, tag: string): void {
    const multi = q.type === "many";
    const labels = answerLabels(this.def, q), order = answerOrder(q);
    const keysOf = (d: Row): Key | Key[] => { const a = d.r.a[q.id]; return multi ? (Array.isArray(a) ? a : []) : a == null || a === "" ? "__none" : (a as Key); };
    const answered = (d: Row): boolean => { const a = d.r.a[q.id]; return multi ? Array.isArray(a) && a.length > 0 : a != null && a !== ""; };
    const whole = !multi && order.length >= 2 && order.length <= 8;
    this.add({
      id: `q:${q.id}`, kind: "answers", section: "questions", q, title: this.label(q.text),
      sub: `${tag} · ${multi ? "several answers allowed; percentages can add up to more than 100%" : q.type === "scale" ? "scale" : "one answer"}`,
      labels, keys: keepsOrder(q) ? order : this.byTotal(order, keysOf), keysOf, answered, chart: "row", others: Boolean(q.other),
      ...(multi ? {} : { varId: q.id }),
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
    const keys = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const num = (d: Row): number | null => { const a = d.r.a[q.id]; return typeof a === "number" ? a : null; };
    // The range changed between versions (all versions shown together): the numbers don't share a scale.
    const mixed = this.D.allVersions ? this.D.ratingRanges[q.id] : undefined;
    const labels: Record<string, string> = {};
    for (const k of keys) labels[k] = String(k);
    this.add({
      id: `q:${q.id}`, kind: "score", section: "questions", q, title: this.label(q.text), sub: `${tag} · rating from ${qlo} to ${qhi}; click a number to filter`,
      ...(mixed ? { mixedNote: `This rating's range changed (${Object.entries(mixed).map(([v, r]) => `version ${v} ${r[0]} to ${r[1]}`).join(", ")}), so a number doesn't mean the same in every version and no average is shown. Pick one version above to compare like with like.` } : {}),
      labels, keys, keysOf: (d) => num(d) ?? -1, answered: (d) => num(d) != null, numberOf: (d) => num(d) ?? NaN, varId: q.id,
      extra: (rows) => { if (!rows.length || mixed) return ""; const s = rows.reduce((t, d) => t + (num(d) ?? 0), 0); return `Average ${(s / rows.length).toFixed(1)} on ${qlo} to ${qhi}`; },
      chart: "bar",
      // Groups (0-6 / 7-8 / 9-10 and the net score) are a 0-10 convention; other ranges get Summary instead.
      views: ["bars", ...(mixed ? [] : lo === 0 && hi === 10 ? (["groups"] as View[]) : (["summary"] as View[])), "table"],
    });
  }

  private addNumber(q: Question, tag: string): void {
    const vals = this.D.responses.map((r) => r.a[q.id]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const title = this.label(q.text), sub = `${tag} · number`;
    if (!vals.length) {
      this.add({ id: `q:${q.id}`, kind: "number", section: "questions", q, title, sub, labels: {}, keys: [], keysOf: () => -Infinity, answered: () => false, chart: "none", views: [] });
      return;
    }
    const { starts, step } = bins(vals, Math.min(10, new Set(vals).size));
    const labels: Record<string, string> = {};
    starts.forEach((x0, i) => {
      const x1 = x0 + step, whole = Number.isInteger(x0) && Number.isInteger(step);
      labels[x0] = starts.length > 1 && i === starts.length - 1 ? `${x0}+` : whole ? (step === 1 ? String(x0) : `${x0}–${x1 - 1}`) : `${x0}–${Number(x1.toPrecision(12))}`;
    });
    const binOf = (v: number): number => { for (let i = starts.length - 1; i >= 0; i--) if (v >= (starts[i] ?? 0)) return starts[i] ?? 0; return starts[0] ?? 0; };
    const num = (d: Row): number | null => { const a = d.r.a[q.id]; return typeof a === "number" && Number.isFinite(a) ? a : null; };
    this.add({
      id: `q:${q.id}`, kind: "number", section: "questions", q, title, sub, labels, keys: starts,
      keysOf: (d) => { const a = num(d); return a == null ? -Infinity : binOf(a); }, answered: (d) => num(d) != null, numberOf: (d) => num(d) ?? NaN, varId: q.id,
      chart: "row", views: ["bars", "summary", "table"],
    });
  }

  /**
   * A saved AI grouping as a chart: one theme per person who wrote an answer, like a one-answer question.
   * A written question's themes are its card; "Other" themes are drawn inside their question's card.
   */
  private addThemes(g: ThemeGroup, tag: string): void {
    const keysOf = (d: Row): Key => g.of.get(d.r.uid) ?? NOT_THEMED;
    const answered = (d: Row): boolean => wrote(g, d.r.a);
    const labels: Record<string, string> = { [NOT_THEMED]: NOT_THEMED_LABEL };
    for (const n of g.names) labels[n] = n;
    // Themes by how many people are in them; people in no theme last.
    const keys: Key[] = [...this.byTotal(g.names, keysOf), ...(this.rows.some((d) => answered(d) && !g.of.has(d.r.uid)) ? [NOT_THEMED] : [])];
    const whole = keys.length >= 2 && keys.length <= 8;
    const q = this.label(g.q.text);
    this.add({
      id: `themes:${g.key}`, kind: "themes", section: "questions", q: g.q, themes: g, varId: `themes:${g.key}`,
      ...(g.other ? { within: `q:${g.q.id}` } : {}),
      title: g.other ? `“Other” answers: ${q}` : q,
      sub: g.other
        ? `What people wrote for “Other”, grouped by AI into ${g.names.length} themes; each answer is in one theme at most`
        : `${tag} · written answers, grouped by AI into ${g.names.length} themes; each answer is in one theme at most`,
      labels, keys, keysOf, answered, chart: "row",
      views: ["bars", ...(whole ? (["pie", "stack"] as View[]) : []), "table"],
      ...(whole ? { whole: { order: keys, ordinal: false } } : {}),
    });
  }

  private addQuotes(q: Question, tag: string): void {
    this.add({
      id: `q:${q.id}`, kind: "quotes", section: "questions", q, title: this.label(q.text), sub: `${tag} · written answers from the respondents matching your filters`,
      labels: {}, keys: [], keysOf: () => "", answered: () => false, chart: "none", views: [],
    });
  }
}
