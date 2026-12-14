// The dashboard's filters, and the only place they are kept: the answers picked on each chart, a theme
// and a map area. Charts never hold filter state of their own; they read it from here and change it here.
//   - Within one chart, picked answers widen the selection (Female OR Male).
//   - Across charts, filters narrow it (Female AND Nairobi AND this theme).
//   - A several-answer question matches when any of the person's answers is picked.
//   - A chart's own counts leave out its own filter (so every answer stays visible and clickable);
//     every other figure uses all the filters.
// Plain TypeScript with no browser or Vue parts, so it can be tested on its own.

export type Key = string | number;
/** One chart's way of reading a row: the answer (or answers) it filters on. */
export type Facet<R> = { id: string; keysOf: (r: R) => Key | Key[] };
export type Area = { s: number; w: number; n: number; e: number };
export type Theme = { id: string; name: string; uids: ReadonlySet<string> };
export type Saved = { picks: Record<string, Key[]>; theme: Theme | null; area: Area | null };
export type Count = { key: Key; value: number };

/** Skip ids for the two filters that aren't charts' answers. */
export const THEME = "theme";
export const AREA = "area";

export const inArea = (a: Area, lat: number, lng: number): boolean => lat >= a.s && lat <= a.n && lng >= a.w && lng <= a.e;

export class Filters<R> {
  private picks = new Map<string, Key[]>();
  private facets = new Map<string, Facet<R>>();
  private cache = new Map<string, R[]>();
  private themeNow: Theme | null = null;
  private areaNow: Area | null = null;
  /** Goes up by one on every change. */
  version = 0;

  private readonly all: readonly R[];
  private readonly uidOf: (r: R) => string;
  private readonly placeOf: (r: R) => [number, number] | null;
  private readonly onChange: () => void;

  constructor(all: readonly R[], uidOf: (r: R) => string, placeOf: (r: R) => [number, number] | null, onChange: () => void = () => {}) {
    this.all = all; this.uidOf = uidOf; this.placeOf = placeOf; this.onChange = onChange;
  }

  add(f: Facet<R>): void { this.facets.set(f.id, f); }

  // ---------- reading ----------
  get theme(): Theme | null { return this.themeNow; }
  get area(): Area | null { return this.areaNow; }
  picked(id: string): readonly Key[] { return this.picks.get(id) ?? []; }
  isOn(id: string, k: Key): boolean { return this.picked(id).includes(k); }
  /** Charts with a filter, in the order their filters were first set. */
  active(): string[] { return [...this.picks.keys()]; }
  any(): boolean { return this.picks.size > 0 || this.themeNow !== null || this.areaNow !== null; }

  /** Does the row pass every filter except `skip` (a chart's id, THEME or AREA)? */
  passes(r: R, skip: string | null = null): boolean {
    const a = this.areaNow;
    if (a && skip !== AREA) { const p = this.placeOf(r); if (!p || !inArea(a, p[0], p[1])) return false; }
    if (this.themeNow && skip !== THEME && !this.themeNow.uids.has(this.uidOf(r))) return false;
    for (const [id, keys] of this.picks) {
      if (id === skip) continue;
      const f = this.facets.get(id);
      if (!f) continue;
      const k = f.keysOf(r);
      if (Array.isArray(k) ? !k.some((x) => keys.includes(x)) : !keys.includes(k)) return false;
    }
    return true;
  }
  /** The rows passing every filter except `skip`'s. Kept until the next change. */
  rows(skip: string | null = null): R[] {
    const id = skip ?? "";
    let out = this.cache.get(id);
    if (!out) { out = this.all.filter((r) => this.passes(r, skip)); this.cache.set(id, out); }
    return out;
  }

  // ---------- changing ----------
  toggle(id: string, k: Key): void {
    const now = this.picked(id);
    this.set(id, now.includes(k) ? now.filter((x) => x !== k) : [...now, k]);
  }
  set(id: string, keys: readonly Key[]): void {
    if (!this.facets.has(id)) return;
    const uniq = [...new Set(keys)];
    if (uniq.length) this.picks.set(id, uniq); else this.picks.delete(id);
    this.changed();
  }
  clear(id: string): void { this.set(id, []); }
  /** Picking the theme already on turns it off. */
  setTheme(t: Theme | null): void {
    this.themeNow = !t || this.themeNow?.id === t.id ? null : t;
    this.changed();
  }
  setArea(a: Area | null): void { this.areaNow = a; this.changed(); }
  clearAll(): void { this.picks.clear(); this.themeNow = null; this.areaNow = null; this.changed(); }

  snapshot(): Saved {
    return { picks: Object.fromEntries([...this.picks].map(([id, keys]) => [id, [...keys]])), theme: this.themeNow, area: this.areaNow };
  }
  /** Puts back saved filters, keeping only the charts and answers `known` still has, and the theme given. */
  restore(s: Saved, known: (id: string) => readonly Key[] | undefined, theme: Theme | null): void {
    this.picks.clear();
    for (const [id, keys] of Object.entries(s.picks)) {
      const have = known(id);
      if (!have || !this.facets.has(id)) continue;
      const kept = keys.filter((k) => have.includes(k));
      if (kept.length) this.picks.set(id, kept);
    }
    this.themeNow = theme;
    this.areaNow = s.area;
    this.changed();
  }

  private changed(): void {
    this.cache.clear();
    this.version++;
    this.onChange();
  }
}

/** How many rows gave each of `keys` (a row with several answers counts once for each). */
export function tally<R>(rows: readonly R[], keysOf: (r: R) => Key | Key[], keys: readonly Key[]): Count[] {
  const n = new Map<Key, number>(keys.map((k) => [k, 0]));
  for (const r of rows) {
    const k = keysOf(r);
    for (const x of Array.isArray(k) ? new Set(k) : [k]) { const c = n.get(x); if (c !== undefined) n.set(x, c + 1); }
  }
  return keys.map((k) => ({ key: k, value: n.get(k) ?? 0 }));
}
