// POST /api/insights/analysis {form, analysis} - save the analysis values a form's team uses (team).
// analysis: { stars: [3 levels, largest first], v: [weak, moderate, strong] (Cramér's V for two groups,
// scaled by √k for bigger tables), rho: [...] (Spearman), eps: [...] (epsilon-squared), minN }.
// Send analysis: null to go back to the defaults. Only values are stored; tests run in the browser.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export const DEFAULTS = { stars: [0.05, 0.01, 0.001], v: [0.1, 0.3, 0.5], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 20 };
const NAMES = { v: "Cramér's V", rho: "Spearman's ρ", eps: "epsilon-squared" };

function nums(x, what) {
  if (!Array.isArray(x) || x.length !== 3) throw new Error(`${what}: give three values.`);
  const v = x.map(Number);
  if (v.some((n) => !Number.isFinite(n))) throw new Error(`${what}: use numbers.`);
  return v.map((n) => Math.round(n * 10000) / 10000);
}

export function cleanAnalysis(a) {
  if (a === null) return null;
  if (!a || typeof a !== "object") throw new Error("Send the analysis values.");
  const out = {};
  const stars = nums(a.stars ?? DEFAULTS.stars, "Significance levels");
  if (!(stars[0] <= 0.2 && stars[0] > stars[1] && stars[1] > stars[2] && stars[2] > 0)) throw new Error("Significance levels: each must be smaller than the one before, between 0 and 0.2.");
  out.stars = stars;
  for (const k of ["v", "rho", "eps"]) {
    const c = nums(a[k] ?? DEFAULTS[k], NAMES[k]);
    if (!(c[0] > 0 && c[0] < c[1] && c[1] < c[2] && c[2] < 1)) throw new Error(`${NAMES[k]}: weak, moderate and strong must rise, between 0 and 1.`);
    out[k] = c;
  }
  const minN = Number(a.minN ?? DEFAULTS.minN);
  if (!Number.isInteger(minN) || minN < 10 || minN > 1000) throw new Error("Minimum respondents: a whole number from 10 to 1000.");
  out.minN = minN;
  return out;
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = String(body.form || "");
  if (!(await c.execute({ sql: "SELECT 1 FROM forms WHERE id = ?", args: [form] })).rows.length) return error(404, "No form with that id.");
  let analysis;
  try { analysis = cleanAnalysis(body.analysis === undefined ? undefined : body.analysis); } catch (err) { return error(400, err.message); }
  const value = analysis ? JSON.stringify(analysis) : null;
  await c.execute({ sql: `INSERT INTO form_settings (form_id, analysis, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET analysis = excluded.analysis, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, value, user.email] });
  await logEvent(c, "info", "analysis values saved", { form, reset: !analysis, by: user.email });
  return json({ ok: true, analysis });
}
