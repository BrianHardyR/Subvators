// Enumerators as people. Each person on the field team has one code that works on every form they are
// assigned to. A row in "enumerators" is one assignment (person × form); answers point at it, so past
// answers keep their enumerator's name. Rows from before the team list have no person and keep their
// own form-only code until someone moves them onto the list.
import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { enumeratorCode, hashCode, checkCode } from "./auth.js";
import { all, one } from "./db.js";

const cleanName = (v: unknown): string => String(v || "").replace(/\s+/g, " ").trim().slice(0, 80);
export { cleanName as cleanEnumeratorName };

// The assignment a code signs in to on a form, or null. Withdrawn people and withdrawn assignments don't sign in.
export async function findByCode(c: Client, form: string, code: string): Promise<{ id: string; name: string; person: string | null } | null> {
  const rows = await all<{ id: string; name: string; person_id: string | null; h: string }>(c, `SELECT e.id, e.name, e.person_id, COALESCE(p.code_hash, e.code_hash) AS h
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id
    WHERE e.form_id = ? AND e.active = 1 AND (p.id IS NULL OR p.active = 1)`, [form]);
  for (const r of rows) if (await checkCode(code, r.h)) return { id: r.id, name: r.name, person: r.person_id || null };
  return null;
}

// Whether an assignment can still send answers (its person and the assignment are both active).
export type Assignment = { id: string; name: string; person_id: string | null; assigned: number; person_active: number };
export async function assignment(c: Client, id: string, form: string): Promise<Assignment | null> {
  return (await one<Assignment>(c, `SELECT e.id, e.name, e.person_id, e.active AS assigned, COALESCE(p.active, 1) AS person_active
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id WHERE e.id = ? AND e.form_id = ?`, [id, form])) ?? null;
}

export async function createPerson(c: Client, name: string, by: string): Promise<{ id: string; name: string; code: string }> {
  const code = enumeratorCode();
  const id = randomUUID();
  await c.execute({ sql: "INSERT INTO enumerator_people (id, name, code_hash, created_by) VALUES (?, ?, ?, ?)", args: [id, name, await hashCode(code), by] });
  return { id, name, code };
}

// Assign a person to a form (or restore an assignment that was withdrawn). Returns the assignment id.
export async function assign(c: Client, personId: string, form: string): Promise<string | null> {
  const p = await one<{ name: string; code_hash: string }>(c, "SELECT name, code_hash FROM enumerator_people WHERE id = ?", [personId]);
  if (!p) return null;
  const row = await one<{ id: string }>(c, "SELECT id FROM enumerators WHERE person_id = ? AND form_id = ?", [personId, form]);
  if (row) {
    await c.execute({ sql: "UPDATE enumerators SET active = 1, name = ? WHERE id = ?", args: [p.name, row.id] });
    return row.id;
  }
  const id = randomUUID();
  // code_hash is required by the table; the person's own code is the one checked at sign-in.
  await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash, person_id) VALUES (?, ?, ?, ?, ?)", args: [id, form, p.name, p.code_hash, personId] });
  return id;
}
