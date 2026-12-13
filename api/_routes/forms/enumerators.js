// GET  /api/forms/enumerators?form=...           - the enumerators assigned to a form, and who else could be (team)
// POST /api/forms/enumerators {form, name}        - add someone new to the team list and assign them; code shown once
// POST /api/forms/enumerators {form, person}      - assign someone already on the team list
// POST /api/forms/enumerators {form, id, active}  - withdraw or restore an assignment on this form only
// Each person has one code for every form they are assigned to (see /api/enumerators).
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import { modeSql, usesCodes } from "../../_lib/forms.js";
import { createPerson, assign, cleanEnumeratorName } from "../../_lib/enumerators.js";

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = new URL(request.url).searchParams.get("form") || "";
  const rows = (await c.execute({ sql: `SELECT e.id, e.name, e.active, e.person_id, e.created_at, COALESCE(p.active, 1) AS person_active,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS responses,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id) AS last_sent
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id WHERE e.form_id = ? ORDER BY lower(e.name)`, args: [form] })).rows;
  const assigned = new Set(rows.filter((r) => Number(r.active)).map((r) => r.person_id).filter(Boolean));
  const others = (await c.execute("SELECT id, name FROM enumerator_people WHERE active = 1 ORDER BY lower(name)")).rows
    .filter((p) => !assigned.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
  return json({
    enumerators: rows.map((r) => ({ id: r.id, name: r.name, person: r.person_id || null, active: Boolean(Number(r.active)), personActive: Boolean(Number(r.person_active)), responses: Number(r.responses), lastSent: r.last_sent })),
    others,
  });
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
  if (body.person) {
    const id = await assign(c, String(body.person), form);
    if (!id) return error(404, "No such enumerator.");
    await logEvent(c, "info", "enumerator assigned", { form, person: body.person, by: user.email });
    return json({ ok: true, id });
  }
  const name = cleanEnumeratorName(body.name);
  if (!name) return error(400, "Enter the enumerator's name.");
  const person = await createPerson(c, name, user.email);
  const id = await assign(c, person.id, form);
  await logEvent(c, "info", "enumerator code issued", { form, person: person.id, by: user.email });
  return json({ id, person: person.id, name, code: person.code }, 201);
}
