// POST /api/forms/publish {id, version, override} - publish a draft version (team).
// Unchecked translations or other warnings block publishing unless override is true.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const row = (await c.execute({ sql: "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", args: [String(body.id || ""), Number(body.version)] })).rows[0];
  if (!row) return error(404, "No such form version.");
  if (row.status === "published") return json({ ok: true, id: body.id, version: Number(body.version), status: "published" });
  const { errors, warnings } = checkDefinition(JSON.parse(row.definition));
  if (errors.length) return json({ error: "Fix the form's problems before publishing.", errors }, 400);
  if (warnings.length && body.override !== true) return json({ error: "Check these before publishing, or publish anyway.", warnings }, 409);
  await c.batch([
    { sql: "UPDATE form_versions SET status = 'published' WHERE form_id = ? AND version = ?", args: [body.id, Number(body.version)] },
    // A closed form stays closed (it is reopened on purpose, with forms/close).
    { sql: "UPDATE forms SET status = CASE WHEN status = 'closed' THEN 'closed' ELSE 'published' END WHERE id = ?", args: [body.id] },
  ], "write");
  await logEvent(c, "info", "form published", { form: body.id, version: Number(body.version), by: user.email, override: body.override === true });
  return json({ ok: true, id: body.id, version: Number(body.version), status: "published" });
}
