// GET  /api/team                      - list team members with what each can do (admins: the "team" scope)
// POST /api/team {email, name, role}  - add a member; returns a temporary password shown once. New members
//                                       start with the default scopes (shared/scopes.ts); admins change them
//                                       on the member's page (/api/team/update, action "scopes").
import { all, db, one } from "../../_lib/db.js";
import { BREAKGLASS, hashPassword, requireUser, temporaryPassword } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import type { Role } from "../../../shared/api/auth.js";
import { effectiveScopes } from "../../../shared/scopes.js";
import type { MemberAdded, MembersReply } from "../../../shared/api/team-members.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c, { scope: "team" });
  const rows = await all<{ email: string; name: string; role: Role; scopes: string | null; must_reset: number; disabled: number }>(c,
    "SELECT email, name, role, scopes, must_reset, disabled FROM team_users ORDER BY email = 'breakglass', name");
  return json({ you: user.email, members: rows.map((r) => ({ email: r.email, name: r.name, role: r.role, scopes: effectiveScopes(r.role, r.scopes), mustReset: Boolean(Number(r.must_reset)), disabled: Boolean(Number(r.disabled)), breakglass: r.email === BREAKGLASS })) } satisfies MembersReply);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "team" });
  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "").trim().slice(0, 80);
  const role: Role = body.role === "admin" ? "admin" : "member";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(400, "Enter a valid email address.");
  if (!name) return error(400, "Enter the person's name.");
  const exists = await one<{ email: string }>(c, "SELECT email FROM team_users WHERE email = ?", [email]);
  if (exists) return error(409, "That person is already on the team.");
  const temp = temporaryPassword();
  await c.execute({ sql: "INSERT INTO team_users (email, name, role, hash, must_reset, created_by) VALUES (?, ?, ?, ?, 1, ?)", args: [email, name, role, await hashPassword(temp), user.email] });
  await logEvent(c, "info", "team member added", { email, role, by: user.email });
  return json({ email, name, role, temporaryPassword: temp } satisfies MemberAdded, 201);
}
