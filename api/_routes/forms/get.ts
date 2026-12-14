// GET /api/forms/get?id=...&version=... - a form's definition (latest version if none given) and its versions (forms)
import { all, db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";
import type { FormDefinition } from "../../../shared/form.js";
import type { FormDetail, FormVersion } from "../../../shared/api/forms.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "forms" });
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const versions = await all<{ version: number; status: FormVersion["status"]; created_by: string; created_at: string }>(c, "SELECT version, status, created_by, created_at FROM form_versions WHERE form_id = ? ORDER BY version", [id]);
  const newest = versions.at(-1);
  if (!newest) return error(404, "No form with that id.");
  const want = Number(url.searchParams.get("version")) || Number(newest.version);
  const row = await one<{ definition: string; status: FormVersion["status"] }>(c, "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", [id, want]);
  if (!row) return error(404, "No such version.");
  const definition = JSON.parse(row.definition) as FormDefinition;
  return json({ id, version: want, status: row.status, definition, ...checkDefinition(definition), versions: versions.map((v) => ({ version: Number(v.version), status: v.status, by: v.created_by, at: v.created_at })) } satisfies FormDetail);
}
