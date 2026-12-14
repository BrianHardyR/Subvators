// POST /api/insights/models {form, models} - save the models a form's team wants to run (results).
// Each model: { name, outcome: { id, kind: "binary"|"number", yes: [answer ids] }, predictors: [{ id, kind: "category"|"number" }] }
// Only the set-up is stored; models are fitted in the browser on the answers being looked at.
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent, messageOf } from "../../_lib/http.js";
import type { ModelsReply, SavedModel } from "../../../shared/api/insights.js";

const ID = /^[a-z0-9_]{1,60}$/;
const MAX_MODELS = 20, MAX_PREDICTORS = 15;

type Given = { name?: unknown; outcome?: { id?: unknown; kind?: unknown; yes?: unknown }; predictors?: unknown };
const isKind = <K extends string>(kinds: readonly K[], k: unknown): k is K => kinds.some((x) => x === k);

export function cleanModels(list: unknown): SavedModel[] {
  if (!Array.isArray(list)) throw new Error("Send a list of models.");
  if (list.length > MAX_MODELS) throw new Error(`Save at most ${MAX_MODELS} models per form.`);
  return list.map((value: unknown): SavedModel => {
    const m = (value && typeof value === "object" ? value : {}) as Given;
    const name = String(m.name || "").trim().slice(0, 80);
    if (!name) throw new Error("Give each model a name.");
    const o = m.outcome || {};
    const oid = typeof o.id === "string" ? o.id : "";
    if (!ID.test(oid) || !isKind(["binary", "number"] as const, o.kind)) throw new Error(`"${name}": choose what to predict.`);
    const yes = Array.isArray(o.yes) ? o.yes.map(String).filter((v) => /^[A-Za-z0-9_-]{1,60}$/.test(v)) : [];
    if (o.kind === "binary" && !yes.length) throw new Error(`"${name}": tick which answers count as the outcome happening.`);
    const preds = Array.isArray(m.predictors) ? m.predictors : [];
    if (!preds.length) throw new Error(`"${name}": choose at least one question to look at.`);
    if (preds.length > MAX_PREDICTORS) throw new Error(`"${name}": use at most ${MAX_PREDICTORS} questions.`);
    const predictors = preds.map((value: unknown) => {
      const p = (value && typeof value === "object" ? value : {}) as { id?: unknown; kind?: unknown };
      const pid = typeof p.id === "string" ? p.id : "";
      if (!ID.test(pid) || !isKind(["category", "number"] as const, p.kind)) throw new Error(`"${name}": a question in the model isn't valid.`);
      if (pid === oid) throw new Error(`"${name}": the outcome can't also be a predictor.`);
      return { id: pid, kind: p.kind };
    });
    return { name, outcome: o.kind === "binary" ? { id: oid, kind: "binary", yes } : { id: oid, kind: "number" }, predictors };
  });
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 50_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "results" });
  const form = String(body.form || "");
  if (!(await one(c, "SELECT 1 FROM forms WHERE id = ?", [form]))) return error(404, "No form with that id.");
  let models: SavedModel[];
  try { models = cleanModels(body.models); } catch (err) { return error(400, messageOf(err)); }
  await c.execute({ sql: `INSERT INTO form_settings (form_id, models, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET models = excluded.models, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, JSON.stringify(models), user.email] });
  await logEvent(c, "info", "models saved", { form, count: models.length, by: user.email });
  return json({ ok: true, models } satisfies ModelsReply);
}
