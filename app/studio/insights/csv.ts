// The answers as a spreadsheet (CSV): one row per interview, one column per question, with answer
// labels rather than ids. COLUMNS says what each fixed column means, for the Download page.
import type { FormDefinition } from "@shared/form.js";
import type { ResponseRow } from "@shared/api/insights.js";
import { answerLabels, hasOptions, tr } from "./labels.js";

export const COLUMNS: [name: string, meaning: string][] = [
  ["interview_id", "A random id for the interview. It isn't linked to anyone's name or phone."],
  ["version", "The form version the interview used."],
  ["language", "The language the interview was done in (its code, such as en or sw)."],
  ["enumerator", "The enumerator who sent it, when one did."],
  ["link", "The tracked link a respondent came through (\"Main link\" for the form's own link)."],
  ["filled_by", "respondent (on their own phone) or enumerator."],
  ["started", "When the interview started, in UTC."],
  ["finished", "When it was sent, in UTC."],
  ["complete", "yes when the interview reached the end; no when it stopped early."],
  ["lat", "Latitude, rounded to about 100 m, when the phone allowed its location."],
  ["lng", "Longitude, rounded the same way."],
  ["location_from", "phone location, or network when it came from the phone's network instead."],
  ["country", "Country of the phone's network when the answers were sent."],
  ["region", "Region of the network, when known."],
  ["town", "Town of the network, when known. Networks often route through a big city."],
];

/** The CSV text (with a byte-order mark so spreadsheet programs read it as UTF-8). */
export function toCsv(def: FormDefinition, rows: ResponseRow[]): string {
  const head = COLUMNS.map((c) => c[0]);
  for (const q of def.questions) { head.push(q.id); if (q.other) head.push(`${q.id}_other`); }
  const lines: unknown[][] = [head];
  for (const r of rows) {
    const pl = r.place ?? { country: null, region: null, city: null };
    const row: unknown[] = [r.uid, r.v, r.lang, r.e || "", r.e ? "" : r.l || (r.by === "respondent" ? "Main link" : ""), r.by || "", r.started || "", r.finished || "", r.complete ? "yes" : "no",
      r.lat ?? "", r.lng ?? "", r.geo === "device" ? "phone location" : r.geo === "network" ? "network" : "", pl.country || "", pl.region || "", pl.city || ""];
    for (const q of def.questions) {
      const a = r.a[q.id], labels = answerLabels(def, q);
      row.push(a == null ? "" : Array.isArray(a) ? a.map((x) => labels[x] || x).join("; ") : (hasOptions(q) && labels[String(a)] != null) || q.type === "consent" ? labels[String(a)] || a : a);
      if (q.other) row.push(r.a[`${q.id}_other`] || "");
    }
    lines.push(row);
  }
  return "﻿" + lines.map((l) => l.map((v) => { const s = String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
}

/** One column per question: its id, the question and how it is written. */
export function questionColumns(def: FormDefinition): [name: string, meaning: string][] {
  const out: [string, string][] = [];
  for (const q of def.questions) {
    const how = q.type === "many" ? "Answer labels, separated by “; ”." : hasOptions(q) || q.type === "consent" ? "The answer's label." : q.type === "score" ? "The rating, a number." : q.type === "number" ? "A number." : "The written answer.";
    out.push([q.id, `${tr(def, q.text)} ${how}`]);
    if (q.other) out.push([`${q.id}_other`, "What they wrote for “Other”."]);
  }
  return out;
}

export function download(name: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
