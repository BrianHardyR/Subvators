// POST /api/insights/analysis {form, analysis} - save the analysis values a form's team uses (results).
// analysis: { stars: [3 levels, largest first], v: [weak, moderate, strong] (Cramér's V for two groups,
// scaled by √k for bigger tables), rho: [...] (Spearman), eps: [...] (epsilon-squared), minN }.
// Send analysis: null to go back to the defaults. Only values are stored; tests run in the browser.
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent, messageOf } from "../../_lib/http.js";
import type { AnalysisReply, AnalysisValues } from "../../../shared/api/insights.js";

export const DEFAULTS: AnalysisValues = { stars: [0.05, 0.01, 0.001], v: [0.1, 0.3, 0.5], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 20 };
type Measure = "v" | "rho" | "eps";
const MEASURES: Measure[] = ["v", "rho", "eps"];
const NAMES: Record<Measure, string> = { v: "Cramér's V", rho: "Spearman's ρ", eps: "epsilon-squared" };

function nums(x: unknown, what: string): [number, number, number] {
  if (!Array.isArray(x) || x.length !== 3) throw new Error(`${what}: give three values.`);
  const v = x.map(Number);
  if (v.some((n) => !Number.isFinite(n))) throw new Error(`${what}: use numbers.`);
  const [a = 0, b = 0, c = 0] = v.map((n) => Math.round(n * 10000) / 10000);
  return [a, b, c];
}

export function cleanAnalysis(input: unknown): AnalysisValues | null {
  if (input === null) return null;
  if (!input || typeof input !== "object") throw new Error("Send the analysis values.");
  const a = input as Partial<Record<keyof AnalysisValues, unknown>>;
  const stars = nums(a.stars ?? DEFAULTS.stars, "Significance levels");
  if (!(stars[0] <= 0.2 && stars[0] > stars[1] && stars[1] > stars[2] && stars[2] > 0)) throw new Error("Significance levels: each must be smaller than the one before, between 0 and 0.2.");
  const out: AnalysisValues = { ...DEFAULTS, stars };
  for (const k of MEASURES) {
    const c = nums(a[k] ?? DEFAULTS[k], NAMES[k]);
    if (!(c[0] > 0 && c[0] < c[1] && c[1] < c[2] && c[2] < 1)) throw new Error(`${NAMES[k]}: weak, moderate and strong must rise, between 0 and 1.`);
    out[k] = c;
  }
  const minN = Number(a.minN ?? DEFAULTS.minN);
  if (!Number.isInteger(minN) || minN < 10 || minN > 1000) throw new Error("Minimum respondents: a whole number from 10 to 1000.");
  out.minN = minN;
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "results" });
  const form = String(body.form || "");
  if (!(await one(c, "SELECT 1 FROM forms WHERE id = ?", [form]))) return error(404, "No form with that id.");
  let analysis: AnalysisValues | null;
  try { analysis = cleanAnalysis(body.analysis); } catch (err) { return error(400, messageOf(err)); }
  const value = analysis ? JSON.stringify(analysis) : null;
  await c.execute({ sql: `INSERT INTO form_settings (form_id, analysis, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET analysis = excluded.analysis, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, value, user.email] });
  await logEvent(c, "info", "analysis values saved", { form, reset: !analysis, by: user.email });
  return json({ ok: true, analysis } satisfies AnalysisReply);
}
