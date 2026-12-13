// GET  /api/team                      - list team members (admins only)
// POST /api/team {email, name, role}  - add a member; returns a temporary password shown once
import { db } from "../../_lib/db.js";
import { BREAKGLASS, hashPassword, requireUser, temporaryPassword } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function GET(request) {
  const c = await db();
  const { user, fail } = await requireUser(request, c, { admin: true });
  if (fail) return error(...fail);
  const rows = (await c.execute("SELECT email, name, role, must_reset, disabled, created_at FROM team_users ORDER BY email = 'breakglass', name")).rows;
  return json({ you: user.email, members: rows.map((r) => ({ email: r.email, name: r.name, role: r.role, mustReset: Boolean(Number(r.must_reset)), disabled: Boolean(Number(r.disabled)), breakglass: r.email === BREAKGLASS })) });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c, { admin: true });
  if (fail) return error(...fail);
  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "").trim().slice(0, 80);
  const role = body.role === "admin" ? "admin" : "member";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(400, "Enter a valid email address.");
  if (!name) return error(400, "Enter the person's name.");
  const exists = (await c.execute({ sql: "SELECT 1 FROM team_users WHERE email = ?", args: [email] })).rows.length;
  if (exists) return error(409, "That person is already on the team.");
  const temp = temporaryPassword();
  await c.execute({ sql: "INSERT INTO team_users (email, name, role, hash, must_reset, created_by) VALUES (?, ?, ?, ?, 1, ?)", args: [email, name, role, await hashPassword(temp), user.email] });
  await logEvent(c, "info", "team member added", { email, role, by: user.email });
  return json({ email, name, role, temporaryPassword: temp }, 201);
}
