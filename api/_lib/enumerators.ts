// Enumerators as people. Each person on the field team has one code that works on every form they are
// assigned to. A row in "enumerators" is one assignment (person × form); answers point at it, so past
// answers keep their enumerator's name. Rows from before the team list have no person and keep their
// own form-only code until someone moves them onto the list.
import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { enumeratorCode, hashCode, checkCode, codeKey, codeId, codeIdPrefix } from "./auth.js";
import { all, one } from "./db.js";

const cleanName = (v: unknown): string => String(v || "").replace(/\s+/g, " ").trim().slice(0, 80);
export { cleanName as cleanEnumeratorName };

// The assignment a code signs in to on a form, or null. Withdrawn people and withdrawn assignments don't sign in.
// The code's keyed id finds the matching row, and only that row's hash is checked with scrypt. Codes made
// before ids were kept (or under an earlier SESSION_SECRET) have no current id: only those rows are tried
// one by one, and a code that matches gets its id stored, so it is found directly from then on.
type CodeRow = { id: string; name: string; person_id: string | null; h: string; cid: string | null };
export async function findByCode(c: Client, form: string, code: string): Promise<{ id: string; name: string; person: string | null; key: string } | null> {
  const id = codeId(code), prefix = codeIdPrefix();
  const rows = await all<CodeRow>(c, `SELECT e.id, e.name, e.person_id, h, cid FROM (
      SELECT e.id, e.name, e.person_id, COALESCE(p.code_hash, e.code_hash) AS h, CASE WHEN p.id IS NULL THEN e.code_id ELSE p.code_id END AS cid
      FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id
      WHERE e.form_id = ? AND e.active = 1 AND (p.id IS NULL OR p.active = 1)) e
    WHERE cid = ? OR cid IS NULL OR substr(cid, 1, ?) <> ?`, [form, id, prefix.length, prefix]);
  const found = (r: CodeRow) => ({ id: r.id, name: r.name, person: r.person_id || null, key: codeKey(r.h) });
  for (const r of rows) if (r.cid === id && await checkCode(code, r.h)) return found(r);
  for (const r of rows) {
    if (r.cid === id || !await checkCode(code, r.h)) continue;
    await c.execute(r.person_id
      ? { sql: "UPDATE enumerator_people SET code_id = ? WHERE id = ? AND code_hash = ?", args: [id, r.person_id, r.h] }
      : { sql: "UPDATE enumerators SET code_id = ? WHERE id = ? AND code_hash = ?", args: [id, r.id, r.h] });
    return found(r);
  }
  return null;
}

/** A new code, with what is stored for it: its scrypt hash and its keyed lookup id. */
export async function newCode(): Promise<{ code: string; hash: string; id: string }> {
  const code = enumeratorCode();
  return { code, hash: await hashCode(code), id: codeId(code) };
}

// The assignment a phone token speaks for, if it can still send answers: the person and the assignment are
// both active, and the token was made with the code that is current now (not one since replaced).
export type Assignment = { id: string; name: string; person_id: string | null };
export type TokenCheck = { ok: true; e: Assignment } | { ok: false; status: 401 | 403; message: string };
export async function tokenAssignment(c: Client, token: Record<string, unknown> | null, form: string): Promise<TokenCheck> {
  const again = { ok: false, status: 401, message: "Sign this phone in with your enumerator code again." } as const;
  if (!token || token.kind !== "enumerator" || token.f !== form || typeof token.k !== "string") return again;
  const e = await one<Assignment & { assigned: number; person_active: number; h: string }>(c, `SELECT e.id, e.name, e.person_id, e.active AS assigned,
    COALESCE(p.active, 1) AS person_active, COALESCE(p.code_hash, e.code_hash) AS h
    FROM enumerators e LEFT JOIN enumerator_people p ON p.id = e.person_id WHERE e.id = ? AND e.form_id = ?`, [String(token.e), form]);
  if (!e || !Number(e.assigned) || !Number(e.person_active)) return { ok: false, status: 403, message: "This enumerator code has been withdrawn. Check with your supervisor." };
  if (codeKey(e.h) !== token.k) return { ok: false, status: 401, message: "Your enumerator code was replaced. Sign this phone in with the new code." };
  return { ok: true, e: { id: e.id, name: e.name, person_id: e.person_id } };
}

export async function createPerson(c: Client, name: string, by: string): Promise<{ id: string; name: string; code: string }> {
  const code = await newCode();
  const id = randomUUID();
  await c.execute({ sql: "INSERT INTO enumerator_people (id, name, code_hash, code_id, created_by) VALUES (?, ?, ?, ?, ?)", args: [id, name, code.hash, code.id, by] });
  return { id, name, code: code.code };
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
