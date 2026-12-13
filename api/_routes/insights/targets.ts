// POST /api/insights/targets {form, targets} - save a form's sample targets (team).
// targets: { total: n, by: question id or null, groups: { optionId: n }, calc: {population, margin, confidence} }
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

const whole = (n) => Number.isInteger(n) && n >= 0 && n <= 10_000_000;

export async function POST(request) {
  let body;
  try { body = await readJson(request, 20_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = String(body.form || "");
  if (!(await c.execute({ sql: "SELECT 1 FROM forms WHERE id = ?", args: [form] })).rows.length) return error(404, "No form with that id.");
  const t = body.targets;
  if (t === null) {
    await c.execute({ sql: "UPDATE form_settings SET targets = NULL, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE form_id = ?", args: [user.email, form] });
    return json({ ok: true, targets: null });
  }
  if (!t || !whole(t.total) || t.total < 1) return error(400, "Enter the total number of interviews you are aiming for.");
  const groups = {};
  if (t.by) {
    if (typeof t.by !== "string" || !t.groups || typeof t.groups !== "object") return error(400, "Give a target for each group.");
    for (const [k, v] of Object.entries(t.groups)) { if (!whole(v)) return error(400, "Group targets must be whole numbers."); groups[k] = v; }
  }
  const calc = t.calc && typeof t.calc === "object" ? { population: Number(t.calc.population) || null, margin: Number(t.calc.margin) || null, confidence: Number(t.calc.confidence) || null } : null;
  const clean = { total: t.total, by: t.by || null, groups, calc };
  await c.execute({ sql: `INSERT INTO form_settings (form_id, targets, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET targets = excluded.targets, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, JSON.stringify(clean), user.email] });
  await logEvent(c, "info", "sample targets saved", { form, by: user.email });
  return json({ ok: true, targets: clean });
}
