// GET  /api/forms/enumerators?form=...           - the enumerators assigned to a form, and who else could be (forms)
// POST /api/forms/enumerators {form, name}        - add someone new to the team list and assign them; code shown once
//                                                   (also needs the "enumerators" scope: it makes a new code)
// POST /api/forms/enumerators {form, person}      - assign someone already on the team list
// POST /api/forms/enumerators {form, id, active}  - withdraw or restore an assignment on this form only
// Each person has one code for every form they are assigned to (see /api/enumerators).
import { all, db, one } from "../../_lib/db.js";
import { noAccess, requireUser } from "../../_lib/auth.js";
import { can } from "../../../shared/scopes.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import { modeSql, usesCodes } from "../../_lib/forms.js";
import { createPerson, assign, cleanEnumeratorName } from "../../_lib/enumerators.js";
import type { EnumeratorAssigned, EnumeratorIssued, FormEnumerators, Ok } from "../../../shared/api/forms.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "forms" });
  const form = new URL(request.url).searchParams.get("form") || "";
  const rows = await all<{ id: string; name: string; active: number; person_id: string | null; created_at: string; person_active: number; responses: number; last_sent: string | null }>(c, `SELECT e.id, e.name, e.active, e.person_id, e.created_at, COALESCE(p.active, 1) AS person_active,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS responses,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id) AS last_sent
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id WHERE e.form_id = ? ORDER BY lower(e.name)`, [form]);
  const assigned = new Set(rows.filter((r) => Number(r.active)).map((r) => r.person_id).filter(Boolean));
  const others = (await all<{ id: string; name: string }>(c, "SELECT id, name FROM enumerator_people WHERE active = 1 ORDER BY lower(name)"))
    .filter((p) => !assigned.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
  return json({
    enumerators: rows.map((r) => ({ id: r.id, name: r.name, person: r.person_id || null, active: Boolean(Number(r.active)), personActive: Boolean(Number(r.person_active)), responses: Number(r.responses), lastSent: r.last_sent })),
    others,
  } satisfies FormEnumerators);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "forms" });
  const form = String(body.form || "");
  const formRow = await one<{ mode: string }>(c, `SELECT ${modeSql()} AS mode FROM forms WHERE id = ?`, [form]);
  if (!formRow) return error(404, "No form with that id.");
  if (body.id) {
    await c.execute({ sql: "UPDATE enumerators SET active = ? WHERE id = ? AND form_id = ?", args: [body.active ? 1 : 0, String(body.id), form] });
    await logEvent(c, "info", body.active ? "enumerator restored" : "enumerator withdrawn", { form, id: body.id, by: user.email });
    return json({ ok: true } satisfies Ok);
  }
  if (!usesCodes(formRow.mode)) return error(400, "Only forms filled in by enumerators use enumerator codes.");
  if (body.person) {
    const id = await assign(c, String(body.person), form);
    if (!id) return error(404, "No such enumerator.");
    await logEvent(c, "info", "enumerator assigned", { form, person: body.person, by: user.email });
    return json({ ok: true, id } satisfies EnumeratorAssigned);
  }
  if (!can(user, "enumerators")) return error(403, noAccess("enumerators"));
  const name = cleanEnumeratorName(body.name);
  if (!name) return error(400, "Enter the enumerator's name.");
  const person = await createPerson(c, name, user.email);
  const id = await assign(c, person.id, form);
  await logEvent(c, "info", "enumerator code issued", { form, person: person.id, by: user.email });
  return json({ id, person: person.id, name, code: person.code } satisfies EnumeratorIssued, 201);
}
