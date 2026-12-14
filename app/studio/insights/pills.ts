// How a filter is put in words, the same in the filter bar's pills and on the charts' base lines.
import type { Entry } from "./engine.js";
import { answerOrder, type Key } from "./labels.js";

// A question's chosen answers in answer order (ratings by number).
export function ordered(e: Entry, vals: Key[]): Key[] {
  const q = e.q;
  if (q?.type === "score") return [...vals].sort((a, b) => Number(a) - Number(b));
  if (q) { const o = answerOrder(q).map(String); return [...vals].sort((a, b) => o.indexOf(String(a)) - o.indexOf(String(b))); }
  return [...vals];
}
// What a pill shows: one answer; neighbouring rating numbers as a range ("0–6", "0–2, 4–6"); otherwise up to two answers and "+n".
export function summary(e: Entry, vals: Key[]): string {
  const lab = (v: Key): string => e.labels[v] ?? String(v);
  if (vals.length === 1) return lab(vals[0] ?? "");
  if (e.q?.type === "score" && vals.every((v) => Number.isInteger(Number(v)))) {
    const runs: [number, number][] = [];
    for (const n of vals.map(Number)) { const r = runs.at(-1); if (r && n === r[1] + 1) r[1] = n; else runs.push([n, n]); }
    const parts = runs.map((r) => (r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`));
    return parts.length > 3 ? `${parts.slice(0, 2).join(", ")} +${parts.length - 2}` : parts.join(", ");
  }
  return vals.length <= 2 ? vals.map(lab).join(", ") : `${lab(vals[0] ?? "")}, ${lab(vals[1] ?? "")} +${vals.length - 2}`;
}
