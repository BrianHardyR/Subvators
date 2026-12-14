// The field team: enumerators as people, each with one code for every form they're assigned to (the "enumerators" scope).
// GET  /api/enumerators                    - everyone on the list with their forms, older form-only codes, and the forms that use codes
// POST /api/enumerators {name, forms?}     - add someone; their code is returned once
// POST /api/enumerators {id, name}         - rename (their forms and answers follow)
// POST /api/enumerators {id, active}       - withdraw or restore them on every form
// POST /api/enumerators {id, newCode:true} - a new code (the old one stops working); returned once
// POST /api/enumerators {id, assign|unassign: formId}
// POST /api/enumerators {adopt: enumeratorRowId} - move an older form-only code onto the list, with every
//                                          older code of the same name; they get one new code
import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { all, db, one } from "../_lib/db.js";
import { requireUser } from "../_lib/auth.js";
import { modeSql, usesCodes } from "../_lib/forms.js";
import { createPerson, assign, cleanEnumeratorName, newCode } from "../_lib/enumerators.js";
import { json, error, readJson, logEvent } from "../_lib/http.js";
import type { CodeForm, CodeReplaced, FieldPerson, FieldTeam, OlderCode, PersonAdded } from "../../shared/api/team.js";
import type { Ok } from "../../shared/api/forms.js";

async function codeForms(c: Client): Promise<CodeForm[]> {
  return (await all<CodeForm>(c, `SELECT id, title, ${modeSql()} AS mode, status FROM forms ORDER BY title`))
    .filter((f) => usesCodes(f.mode)).map((f) => ({ id: f.id, title: f.title, mode: f.mode, status: f.status }));
}

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "enumerators" });
  const rows = await all<{ id: string; person_id: string | null; form_id: string; name: string; active: number; title: string; n: number; last: string | null }>(c, `SELECT e.id, e.person_id, e.form_id, e.name, e.active, f.title,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS n,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS last
    FROM enumerators e JOIN forms f ON f.id = e.form_id ORDER BY f.title`);
  const people = (await all<{ id: string; name: string; active: number; created_at: string }>(c, "SELECT id, name, active, created_at FROM enumerator_people ORDER BY lower(name)")).map((p): FieldPerson => {
    const mine = rows.filter((r) => r.person_id === p.id);
    const last = mine.map((r) => r.last).filter(Boolean).sort().at(-1) || null;
    return {
      id: p.id, name: p.name, active: Boolean(Number(p.active)), created: p.created_at, last,
      responses: mine.reduce((s, r) => s + Number(r.n), 0),
      forms: mine.map((r) => ({ id: r.form_id, title: r.title, active: Boolean(Number(r.active)), responses: Number(r.n) })),
    };
  });
  const older = rows.filter((r) => !r.person_id).map((r): OlderCode => ({ id: r.id, name: r.name, form: r.form_id, title: r.title, active: Boolean(Number(r.active)), responses: Number(r.n) }));
  return json({ people, older, forms: await codeForms(c) } satisfies FieldTeam);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "enumerators" });
  const allowed = new Set((await codeForms(c)).map((f) => f.id));

  if (body.adopt) {
    const row = await one<{ id: string; name: string }>(c, "SELECT id, name FROM enumerators WHERE id = ? AND person_id IS NULL", [String(body.adopt)]);
    if (!row) return error(404, "That code is already on the team list, or no longer exists.");
    const person = await createPerson(c, row.name, user.email);
    const moved = await c.execute({ sql: `UPDATE enumerators SET person_id = ? WHERE person_id IS NULL AND lower(name) = lower(?)`, args: [person.id, row.name] });
    await logEvent(c, "info", "enumerator moved to the team list", { id: person.id, forms: moved.rowsAffected, by: user.email });
    return json({ person: { id: person.id, name: person.name }, code: person.code, forms: moved.rowsAffected } satisfies PersonAdded);
  }

  if (!body.id) {
    const name = cleanEnumeratorName(body.name);
    if (!name) return error(400, "Enter the enumerator's name.");
    const forms = (Array.isArray(body.forms) ? (body.forms as unknown[]) : []).map(String).filter((f) => allowed.has(f));
    const person = await createPerson(c, name, user.email);
    for (const f of forms) await assign(c, person.id, f);
    await logEvent(c, "info", "enumerator added", { id: person.id, forms: forms.length, by: user.email });
    return json({ person: { id: person.id, name }, code: person.code } satisfies PersonAdded, 201);
  }

  const id = String(body.id);
  const p = await one<{ id: string; name: string }>(c, "SELECT id, name FROM enumerator_people WHERE id = ?", [id]);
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
    const code = await newCode();
    await c.execute({ sql: "UPDATE enumerator_people SET code_hash = ?, code_id = ? WHERE id = ?", args: [code.hash, code.id, id] });
    await logEvent(c, "info", "enumerator code replaced", { id, by: user.email });
    return json({ ok: true, code: code.code, name: p.name } satisfies CodeReplaced);
  }
  return json({ ok: true } satisfies Ok);
}
