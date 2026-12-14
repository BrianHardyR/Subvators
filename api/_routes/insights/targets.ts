// POST /api/insights/targets {form, targets} - save a form's sample targets (results).
// targets: { total: n, by: question id or null, groups: { optionId: n }, calc: {population, margin, confidence} }
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import type { SampleTargets, TargetsReply } from "../../../shared/api/insights.js";

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10_000_000;

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 20_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "results" });
  const form = String(body.form || "");
  if (!(await one(c, "SELECT 1 FROM forms WHERE id = ?", [form]))) return error(404, "No form with that id.");
  if (body.targets === null) {
    await c.execute({ sql: "UPDATE form_settings SET targets = NULL, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE form_id = ?", args: [user.email, form] });
    return json({ ok: true, targets: null } satisfies TargetsReply);
  }
  const t = body.targets && typeof body.targets === "object" ? body.targets as { total?: unknown; by?: unknown; groups?: unknown; calc?: unknown } : null;
  if (!t || !whole(t.total) || t.total < 1) return error(400, "Enter the total number of interviews you are aiming for.");
  const groups: Record<string, number> = {};
  if (t.by) {
    if (typeof t.by !== "string" || !t.groups || typeof t.groups !== "object") return error(400, "Give a target for each group.");
    for (const [k, v] of Object.entries(t.groups)) { if (!whole(v)) return error(400, "Group targets must be whole numbers."); groups[k] = v; }
  }
  const given = t.calc && typeof t.calc === "object" ? t.calc as { population?: unknown; margin?: unknown; confidence?: unknown } : null;
  const calc = given ? { population: Number(given.population) || null, margin: Number(given.margin) || null, confidence: Number(given.confidence) || null } : null;
  const clean: SampleTargets = { total: t.total, by: typeof t.by === "string" && t.by ? t.by : null, groups, calc };
  await c.execute({ sql: `INSERT INTO form_settings (form_id, targets, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET targets = excluded.targets, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, JSON.stringify(clean), user.email] });
  await logEvent(c, "info", "sample targets saved", { form, by: user.email });
  return json({ ok: true, targets: clean } satisfies TargetsReply);
}
