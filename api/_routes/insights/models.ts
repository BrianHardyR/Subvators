// POST /api/insights/models {form, models} - save the models a form's team wants to run (team).
// Each model: { name, outcome: { id, kind: "binary"|"number", yes: [answer ids] }, predictors: [{ id, kind: "category"|"number" }] }
// Only the set-up is stored; models are fitted in the browser on the answers being looked at.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

const ID = /^[a-z0-9_]{1,60}$/;
const MAX_MODELS = 20, MAX_PREDICTORS = 15;

export function cleanModels(list) {
  if (!Array.isArray(list)) throw new Error("Send a list of models.");
  if (list.length > MAX_MODELS) throw new Error(`Save at most ${MAX_MODELS} models per form.`);
  return list.map((m) => {
    const name = String((m && m.name) || "").trim().slice(0, 80);
    if (!name) throw new Error("Give each model a name.");
    const o = m.outcome || {};
    if (!ID.test(o.id || "") || !["binary", "number"].includes(o.kind)) throw new Error(`"${name}": choose what to predict.`);
    const yes = o.kind === "binary" ? (Array.isArray(o.yes) ? o.yes.map(String).filter((v) => /^[A-Za-z0-9_-]{1,60}$/.test(v)) : []) : undefined;
    if (o.kind === "binary" && !yes.length) throw new Error(`"${name}": tick which answers count as the outcome happening.`);
    const preds = Array.isArray(m.predictors) ? m.predictors : [];
    if (!preds.length) throw new Error(`"${name}": choose at least one question to look at.`);
    if (preds.length > MAX_PREDICTORS) throw new Error(`"${name}": use at most ${MAX_PREDICTORS} questions.`);
    const predictors = preds.map((p) => {
      if (!ID.test((p && p.id) || "") || !["category", "number"].includes(p.kind)) throw new Error(`"${name}": a question in the model isn't valid.`);
      if (p.id === o.id) throw new Error(`"${name}": the outcome can't also be a predictor.`);
      return { id: p.id, kind: p.kind };
    });
    return { name, outcome: o.kind === "binary" ? { id: o.id, kind: "binary", yes } : { id: o.id, kind: "number" }, predictors };
  });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 50_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = String(body.form || "");
  if (!(await c.execute({ sql: "SELECT 1 FROM forms WHERE id = ?", args: [form] })).rows.length) return error(404, "No form with that id.");
  let models;
  try { models = cleanModels(body.models); } catch (err) { return error(400, err.message); }
  await c.execute({ sql: `INSERT INTO form_settings (form_id, models, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(form_id) DO UPDATE SET models = excluded.models, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [form, JSON.stringify(models), user.email] });
  await logEvent(c, "info", "models saved", { form, count: models.length, by: user.email });
  return json({ ok: true, models });
}
