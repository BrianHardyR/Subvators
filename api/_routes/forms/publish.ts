// POST /api/forms/publish {id, version, override} - publish a draft version (forms).
// Unchecked translations or other warnings block publishing unless override is true.
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import type { FormProblems, FormPublished } from "../../../shared/api/forms.js";

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "forms" });
  const id = String(body.id || ""), version = Number(body.version);
  const row = await one<{ definition: string; status: string }>(c, "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", [id, version]);
  if (!row) return error(404, "No such form version.");
  const published: FormPublished = { ok: true, id, version, status: "published" };
  if (row.status === "published") return json(published);
  const { errors, warnings } = checkDefinition(JSON.parse(row.definition));
  if (errors.length) return json({ error: "Fix the form's problems before publishing.", errors } satisfies FormProblems, 400);
  if (warnings.length && body.override !== true) return json({ error: "Check these before publishing, or publish anyway.", warnings } satisfies FormProblems, 409);
  await c.batch([
    { sql: "UPDATE form_versions SET status = 'published' WHERE form_id = ? AND version = ?", args: [id, version] },
    // A closed form stays closed (it is reopened on purpose, with forms/close).
    { sql: "UPDATE forms SET status = CASE WHEN status = 'closed' THEN 'closed' ELSE 'published' END WHERE id = ?", args: [id] },
  ], "write");
  await logEvent(c, "info", "form published", { form: id, version, by: user.email, override: body.override === true });
  return json(published);
}
