// The little chart arithmetic the views need: round tick values, a straight-line scale, quantiles,
// number bins and colour mixing. Plain TypeScript, no browser parts.

/** A round step near span / count (1, 2 or 5 times a power of ten). */
export function niceStep(span: number, count: number): number {
  if (!(span > 0) || !(count > 0)) return 1;
  const raw = span / count, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f >= 7.5 ? 10 : f >= 3.5 ? 5 : f >= 1.5 ? 2 : 1) * p;
}
const tidy = (v: number): number => Number(v.toPrecision(12));

/** Round values from lo to hi, about `count` of them. */
export function ticks(lo: number, hi: number, count: number): number[] {
  if (hi < lo) [lo, hi] = [hi, lo];
  if (hi === lo) return [lo];
  const step = niceStep(hi - lo, count), out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(tidy(v));
  return out;
}
/** The next round number at or above `max` (for a count axis starting at 0). */
export function niceMax(max: number, count = 4): number {
  if (max <= 0) return 1;
  const step = niceStep(max, count);
  return tidy(Math.ceil(max / step) * step);
}

export type Linear = ((v: number) => number) & { domain: [number, number]; range: [number, number]; ticks: (n: number) => number[] };
export function linear(domain: [number, number], range: [number, number]): Linear {
  const [d0, d1] = domain, [r0, r1] = range, k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return Object.assign((v: number) => r0 + (v - d0) * k, { domain, range, ticks: (n: number) => ticks(d0, d1, n) });
}

/** The p-quantile of sorted numbers, interpolating between neighbours (as spreadsheets do). */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * p, lo = Math.floor(i), a = sorted[lo] ?? 0, b = sorted[Math.min(sorted.length - 1, lo + 1)] ?? a;
  return a + (b - a) * (i - lo);
}

/** Bins for numbers answered: up to `count` bins of a round width; each bin is [start, next start). */
export function bins(values: readonly number[], count: number): { starts: number[]; step: number } {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!values.length) return { starts: [], step: 1 };
  if (lo === hi) return { starts: [lo], step: 1 };
  const step = niceStep(hi - lo, count), starts: number[] = [];
  for (let s = Math.floor(lo / step) * step; s <= hi; s = tidy(s + step)) starts.push(tidy(s));
  return { starts, step };
}

// ---------- colours (#rrggbb) ----------
const rgbOf = (hex: string): [number, number, number] => {
  const h = hex.replace("#", ""), n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = (c: number[]): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
/** `n` colours evenly from a to b. */
export function ramp(a: string, b: string, n: number): string[] {
  const x = rgbOf(a), y = rgbOf(b);
  return Array.from({ length: n }, (_, i) => { const t = n < 2 ? 0 : i / (n - 1); return hexOf(x.map((v, j) => v + ((y[j] ?? v) - v) * t)); });
}
/** Dark text on light colours, white on dark ones. */
export function inkOn(hex: string): string {
  const [r, g, b] = rgbOf(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55 ? "#111611" : "#fff";
}
