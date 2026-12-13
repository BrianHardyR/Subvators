// The field team: enumerators as people, each with one code for every form they're assigned to (team).
// GET  /api/enumerators                    - everyone on the list with their forms, older form-only codes, and the forms that use codes
// POST /api/enumerators {name, forms?}     - add someone; their code is returned once
// POST /api/enumerators {id, name}         - rename (their forms and answers follow)
// POST /api/enumerators {id, active}       - withdraw or restore them on every form
// POST /api/enumerators {id, newCode:true} - a new code (the old one stops working); returned once
// POST /api/enumerators {id, assign|unassign: formId}
// POST /api/enumerators {adopt: enumeratorRowId} - move an older form-only code onto the list, with every
//                                          older code of the same name; they get one new code
import { randomUUID } from "node:crypto";
import { db } from "../_lib/db.js";
import { requireUser, enumeratorCode, hashCode } from "../_lib/auth.js";
import { modeSql, usesCodes } from "../_lib/forms.js";
import { createPerson, assign, cleanEnumeratorName } from "../_lib/enumerators.js";
import { json, error, readJson, logEvent } from "../_lib/http.js";

async function codeForms(c) {
  return (await c.execute(`SELECT id, title, ${modeSql()} AS mode, status FROM forms ORDER BY title`)).rows
    .filter((f) => usesCodes(f.mode)).map((f) => ({ id: f.id, title: f.title, mode: f.mode, status: f.status }));
}

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const rows = (await c.execute(`SELECT e.id, e.person_id, e.form_id, e.name, e.active, f.title,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS n,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS last
    FROM enumerators e JOIN forms f ON f.id = e.form_id ORDER BY f.title`)).rows;
  const people = (await c.execute("SELECT id, name, active, created_at FROM enumerator_people ORDER BY lower(name)")).rows.map((p) => {
    const mine = rows.filter((r) => r.person_id === p.id);
    const last = mine.map((r) => r.last).filter(Boolean).sort().at(-1) || null;
    return {
      id: p.id, name: p.name, active: Boolean(Number(p.active)), created: p.created_at, last,
      responses: mine.reduce((s, r) => s + Number(r.n), 0),
      forms: mine.map((r) => ({ id: r.form_id, title: r.title, active: Boolean(Number(r.active)), responses: Number(r.n) })),
    };
  });
  const older = rows.filter((r) => !r.person_id).map((r) => ({ id: r.id, name: r.name, form: r.form_id, title: r.title, active: Boolean(Number(r.active)), responses: Number(r.n) }));
  return json({ people, older, forms: await codeForms(c) });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const allowed = new Set((await codeForms(c)).map((f) => f.id));

  if (body.adopt) {
    const row = (await c.execute({ sql: "SELECT id, name FROM enumerators WHERE id = ? AND person_id IS NULL", args: [String(body.adopt)] })).rows[0];
    if (!row) return error(404, "That code is already on the team list, or no longer exists.");
    const person = await createPerson(c, row.name, user.email);
    const moved = await c.execute({ sql: `UPDATE enumerators SET person_id = ? WHERE person_id IS NULL AND lower(name) = lower(?)`, args: [person.id, row.name] });
    await logEvent(c, "info", "enumerator moved to the team list", { id: person.id, forms: moved.rowsAffected, by: user.email });
    return json({ person: { id: person.id, name: person.name }, code: person.code, forms: moved.rowsAffected });
  }

  if (!body.id) {
    const name = cleanEnumeratorName(body.name);
    if (!name) return error(400, "Enter the enumerator's name.");
    const forms = (Array.isArray(body.forms) ? body.forms : []).map(String).filter((f) => allowed.has(f));
    const person = await createPerson(c, name, user.email);
    for (const f of forms) await assign(c, person.id, f);
    await logEvent(c, "info", "enumerator added", { id: person.id, forms: forms.length, by: user.email });
    return json({ person: { id: person.id, name }, code: person.code }, 201);
  }

  const id = String(body.id);
  const p = (await c.execute({ sql: "SELECT id, name FROM enumerator_people WHERE id = ?", args: [id] })).rows[0];
  if (!p) return error(404, "No such enumerator.");
  if (body.name !== undefined) {
    const name = cleanEnumeratorName(body.name);
    if (!name) return error(400, "Enter the enumerator's name.");
    await c.batch([
      { sql: "UPDATE enumerator_people SET name = ? WHERE id = ?", args: [name, id] },
      { sql: "UPDATE enumerators SET name = ? WHERE person_id = ?", args: [name, id] },
      { sql: "UPDATE share_links SET name = ? WHERE sharer = ?", args: ["Shared by " + name, "enumerator:" + id] },
    ], "write");
  }
  if (body.active !== undefined) {
    await c.execute({ sql: "UPDATE enumerator_people SET active = ? WHERE id = ?", args: [body.active ? 1 : 0, id] });
    await logEvent(c, "info", body.active ? "enumerator restored" : "enumerator withdrawn", { id, by: user.email });
  }
  if (body.assign !== undefined) {
    const f = String(body.assign);
    if (!allowed.has(f)) return error(400, "Only forms filled in by enumerators can be assigned.");
    await assign(c, id, f);
    await logEvent(c, "info", "enumerator assigned", { id, form: f, by: user.email });
  }
  if (body.unassign !== undefined) {
    await c.execute({ sql: "UPDATE enumerators SET active = 0 WHERE person_id = ? AND form_id = ?", args: [id, String(body.unassign)] });
    await logEvent(c, "info", "enumerator unassigned", { id, form: String(body.unassign), by: user.email });
  }
  if (body.newCode === true) {
    const code = enumeratorCode();
    await c.execute({ sql: "UPDATE enumerator_people SET code_hash = ? WHERE id = ?", args: [await hashCode(code), id] });
    await logEvent(c, "info", "enumerator code replaced", { id, by: user.email });
    return json({ ok: true, code, name: p.name });
  }
  return json({ ok: true });
}
