// GET  /api/forms                 - list forms with their latest version and response counts (forms or results: Insights lists them too)
// POST /api/forms {definition}    - save a definition: creates the form, or a new draft version (forms)
import type { InStatement } from "@libsql/client";
import { all, db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition, closedState, modeSql, storedMode } from "../../_lib/forms.js";
import { json, readJson, logEvent } from "../../_lib/http.js";
import type { FormDefinition, Mode } from "../../../shared/form.js";
import type { FormProblems, FormSaved, FormStatus, FormsList } from "../../../shared/api/forms.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: ["forms", "results"] });
  const rows = await all<{ id: string; title: string; mode: Mode; status: FormStatus; closed_at: string | null; closes_at: string | null; created_at: string; latest: number; published: number | null; responses: number; complete: number; updated: string }>(c, `
    SELECT f.id, f.title, ${modeSql("f.")} AS mode, f.status, f.closed_at, f.closes_at, f.created_at,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id) AS latest,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id AND v.status = 'published') AS published,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS responses,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0 AND r.complete = 1) AS complete,
      MAX(f.created_at,
        COALESCE((SELECT MAX(created_at) FROM form_versions v WHERE v.form_id = f.id), ''),
        COALESCE((SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0), '')) AS updated
    FROM forms f ORDER BY updated DESC`);
  // status is "closed" once a scheduled closing time has passed; closedAt says when it closed.
  return json({ forms: rows.map((r) => ({ id: r.id, title: r.title, mode: r.mode, status: closedState(r).closed ? "closed" : r.status, closedAt: closedState(r).at, closesAt: r.closes_at || null, latest: Number(r.latest), published: r.published == null ? null : Number(r.published), responses: Number(r.responses), complete: Number(r.complete), updated: r.updated })) } satisfies FormsList);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 500_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "forms" });
  const { errors, warnings } = checkDefinition(body.definition);
  if (errors.length) return json({ error: "The form has problems to fix first.", errors, warnings } satisfies FormProblems, 400);
  const def = body.definition as FormDefinition; // checked just above
  const title = def.title[def.languages[0] ?? ""] ?? "";
  const existing = await one<{ id: string }>(c, "SELECT id FROM forms WHERE id = ?", [def.id]);
  const latest = existing ? Number((await one<{ v: number }>(c, "SELECT MAX(version) AS v FROM form_versions WHERE form_id = ?", [def.id]))?.v) : 0;
  const latestRow = latest ? await one<{ status: string }>(c, "SELECT status FROM form_versions WHERE form_id = ? AND version = ?", [def.id, latest]) : null;
  // Edit a draft in place; once a version is published, any change becomes a new version.
  const version = latestRow && latestRow.status === "draft" ? latest : latest + 1;
  const stmts: InStatement[] = [];
  const stored = storedMode(def.mode);
  if (!existing) stmts.push({ sql: "INSERT INTO forms (id, title, mode, self_link, created_by) VALUES (?, ?, ?, ?, ?)", args: [def.id, title, stored.mode, stored.selfLink, user.email] });
  else stmts.push({ sql: "UPDATE forms SET title = ?, mode = ?, self_link = ? WHERE id = ?", args: [title, stored.mode, stored.selfLink, def.id] });
  stmts.push({
    sql: `INSERT INTO form_versions (form_id, version, definition, status, created_by) VALUES (?, ?, ?, 'draft', ?)
          ON CONFLICT(form_id, version) DO UPDATE SET definition = excluded.definition, created_by = excluded.created_by, created_at = excluded.created_at`,
    args: [def.id, version, JSON.stringify(def), user.email],
  });
  await c.batch(stmts, "write");
  await logEvent(c, "info", "form saved", { form: def.id, version, by: user.email });
  return json({ id: def.id, version, status: "draft", warnings } satisfies FormSaved, existing ? 200 : 201);
}
