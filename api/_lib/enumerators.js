// Enumerators as people. Each person on the field team has one code that works on every form they are
// assigned to. A row in "enumerators" is one assignment (person × form); answers point at it, so past
// answers keep their enumerator's name. Rows from before the team list have no person and keep their
// own form-only code until someone moves them onto the list.
import { randomUUID } from "node:crypto";
import { enumeratorCode, hashCode, checkCode } from "./auth.js";

const cleanName = (v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 80);
export { cleanName as cleanEnumeratorName };

// The assignment a code signs in to on a form, or null. Withdrawn people and withdrawn assignments don't sign in.
export async function findByCode(c, form, code) {
  const rows = (await c.execute({ sql: `SELECT e.id, e.name, e.person_id, COALESCE(p.code_hash, e.code_hash) AS h
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id
    WHERE e.form_id = ? AND e.active = 1 AND (p.id IS NULL OR p.active = 1)`, args: [form] })).rows;
  for (const r of rows) if (await checkCode(code, r.h)) return { id: r.id, name: r.name, person: r.person_id || null };
  return null;
}

// Whether an assignment can still send answers (its person and the assignment are both active).
export async function assignment(c, id, form) {
  return (await c.execute({ sql: `SELECT e.id, e.name, e.person_id, e.active AS assigned, COALESCE(p.active, 1) AS person_active
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id WHERE e.id = ? AND e.form_id = ?`, args: [id, form] })).rows[0] || null;
}

export async function createPerson(c, name, by) {
  const code = enumeratorCode();
  const id = randomUUID();
  await c.execute({ sql: "INSERT INTO enumerator_people (id, name, code_hash, created_by) VALUES (?, ?, ?, ?)", args: [id, name, await hashCode(code), by] });
  return { id, name, code };
}

// Assign a person to a form (or restore an assignment that was withdrawn). Returns the assignment id.
export async function assign(c, personId, form) {
  const p = (await c.execute({ sql: "SELECT name, code_hash FROM enumerator_people WHERE id = ?", args: [personId] })).rows[0];
  if (!p) return null;
  const row = (await c.execute({ sql: "SELECT id FROM enumerators WHERE person_id = ? AND form_id = ?", args: [personId, form] })).rows[0];
  if (row) {
    await c.execute({ sql: "UPDATE enumerators SET active = 1, name = ? WHERE id = ?", args: [p.name, row.id] });
    return row.id;
  }
  const id = randomUUID();
  // code_hash is required by the table; the person's own code is the one checked at sign-in.
  await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash, person_id) VALUES (?, ?, ?, ?, ?)", args: [id, form, p.name, p.code_hash, personId] });
  return id;
}
