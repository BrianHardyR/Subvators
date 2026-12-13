// GET  /api/forms/enumerators?form=...           - list a form's enumerators (team)
// POST /api/forms/enumerators {form, name}        - issue a code, shown once (team)
// POST /api/forms/enumerators {form, id, active}  - withdraw or restore a code (team)
import { randomUUID } from "node:crypto";
import { db } from "../../_lib/db.js";
import { enumeratorCode, hashCode, requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import { modeSql, usesCodes } from "../../_lib/forms.js";

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = new URL(request.url).searchParams.get("form") || "";
  const rows = (await c.execute({ sql: `SELECT e.id, e.name, e.active, e.created_at,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS responses,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id) AS last_sent
    FROM enumerators e WHERE e.form_id = ? ORDER BY e.name`, args: [form] })).rows;
  return json({ enumerators: rows.map((r) => ({ id: r.id, name: r.name, active: Boolean(Number(r.active)), responses: Number(r.responses), lastSent: r.last_sent })) });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = String(body.form || "");
  const formRow = (await c.execute({ sql: `SELECT ${modeSql()} AS mode FROM forms WHERE id = ?`, args: [form] })).rows[0];
  if (!formRow) return error(404, "No form with that id.");
  if (body.id) {
    await c.execute({ sql: "UPDATE enumerators SET active = ? WHERE id = ? AND form_id = ?", args: [body.active ? 1 : 0, String(body.id), form] });
    await logEvent(c, "info", body.active ? "enumerator restored" : "enumerator withdrawn", { form, id: body.id, by: user.email });
    return json({ ok: true });
  }
  if (!usesCodes(formRow.mode)) return error(400, "Only forms filled in by enumerators use enumerator codes.");
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) return error(400, "Enter the enumerator's name.");
  const code = enumeratorCode();
  const id = randomUUID();
  await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash) VALUES (?, ?, ?, ?)", args: [id, form, name, await hashCode(code)] });
  await logEvent(c, "info", "enumerator code issued", { form, name, by: user.email });
  return json({ id, name, code }, 201);
}
