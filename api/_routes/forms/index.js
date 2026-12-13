// GET  /api/forms                 - list forms with their latest version and response counts (team)
// POST /api/forms {definition}    - save a definition: creates the form, or a new draft version (team)
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { checkDefinition, closedState, modeSql, storedMode } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const rows = (await c.execute(`
    SELECT f.id, f.title, ${modeSql("f.")} AS mode, f.status, f.closed_at, f.closes_at, f.created_at,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id) AS latest,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id AND v.status = 'published') AS published,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS responses,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0 AND r.complete = 1) AS complete,
      MAX(f.created_at,
        COALESCE((SELECT MAX(created_at) FROM form_versions v WHERE v.form_id = f.id), ''),
        COALESCE((SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0), '')) AS updated
    FROM forms f ORDER BY updated DESC`)).rows;
  // status is "closed" once a scheduled closing time has passed; closedAt says when it closed.
  return json({ forms: rows.map((r) => ({ id: r.id, title: r.title, mode: r.mode, status: closedState(r).closed ? "closed" : r.status, closedAt: closedState(r).at, closesAt: r.closes_at || null, latest: Number(r.latest), published: r.published == null ? null : Number(r.published), responses: Number(r.responses), complete: Number(r.complete), updated: r.updated })) });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 500_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const def = body.definition;
  const { errors, warnings } = checkDefinition(def);
  if (errors.length) return json({ error: "The form has problems to fix first.", errors, warnings }, 400);
  const title = def.title[def.languages[0]];
  const existing = (await c.execute({ sql: "SELECT id FROM forms WHERE id = ?", args: [def.id] })).rows[0];
  const latest = existing ? Number((await c.execute({ sql: "SELECT MAX(version) AS v FROM form_versions WHERE form_id = ?", args: [def.id] })).rows[0].v) : 0;
  const latestRow = latest ? (await c.execute({ sql: "SELECT status FROM form_versions WHERE form_id = ? AND version = ?", args: [def.id, latest] })).rows[0] : null;
  // Edit a draft in place; once a version is published, any change becomes a new version.
  const version = latestRow && latestRow.status === "draft" ? latest : latest + 1;
  const stmts = [];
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
  return json({ id: def.id, version, status: "draft", warnings }, existing ? 200 : 201);
}
