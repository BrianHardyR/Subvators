// GET /api/forms/get?id=...&version=... - a form's definition (latest version if none given) and its versions (team)
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const versions = (await c.execute({ sql: "SELECT version, status, created_by, created_at FROM form_versions WHERE form_id = ? ORDER BY version", args: [id] })).rows;
  if (!versions.length) return error(404, "No form with that id.");
  const want = Number(url.searchParams.get("version")) || Number(versions[versions.length - 1].version);
  const row = (await c.execute({ sql: "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", args: [id, want] })).rows[0];
  if (!row) return error(404, "No such version.");
  const definition = JSON.parse(row.definition);
  return json({ id, version: want, status: row.status, definition, ...checkDefinition(definition), versions: versions.map((v) => ({ version: Number(v.version), status: v.status, by: v.created_by, at: v.created_at })) });
}
