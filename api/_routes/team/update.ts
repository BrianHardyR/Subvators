// POST /api/team/update {email, action: "reset" | "disable" | "enable" | "make-admin" | "make-member"} (admins only)
// POST /api/team/update {email, action: "scopes", scopes: [...]} - what a member can do (shared/scopes.ts).
//   Only known scope ids, never "team" (that comes with the admin role); a scope's implied ones are added.
//   Admins have every scope, so theirs can't be changed; their stored list is kept for if they become a member.
// "reset" returns a new temporary password, shown once.
import { db, one } from "../../_lib/db.js";
import { BREAKGLASS, hashPassword, requireUser, temporaryPassword } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import type { Role } from "../../../shared/api/auth.js";
import { cleanScopes } from "../../../shared/scopes.js";
import type { MemberAction, MemberUpdated } from "../../../shared/api/team-members.js";

const ACTIONS: readonly MemberAction[] = ["reset", "disable", "enable", "make-admin", "make-member", "scopes"];
const isAction = (a: string): a is MemberAction => (ACTIONS as readonly string[]).includes(a);

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "team" });
  const email = String(body.email || "").trim().toLowerCase();
  const action = String(body.action || "");
  const row = await one<{ role: Role }>(c, "SELECT role FROM team_users WHERE email = ?", [email]);
  if (!row) return error(404, "No team member with that email.");
  if (email === BREAKGLASS && action !== "disable" && action !== "enable") return error(400, "The setup account can only be switched on or off here. Its password is changed in the website's settings.");
  if (email === user.email && action !== "reset") return error(400, "You can't change your own access. Ask another admin.");
  // updated_at is when the current temporary password was given: only a reset moves it, so switching a
  // member on or changing their role doesn't stretch how long a temporary password works.
  const stamp = "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  let temp: string | null = null;
  let scopes: ReturnType<typeof cleanScopes> | null = null;
  if (action === "scopes") {
    if (row.role === "admin") return error(400, "Admins can do everything already. Make them a member first to choose what they can do.");
    scopes = cleanScopes(body.scopes);
    if (typeof scopes === "string") return error(400, scopes);
    await c.execute({ sql: "UPDATE team_users SET scopes = ? WHERE email = ?", args: [JSON.stringify(scopes), email] });
  } else if (action === "reset") {
    temp = temporaryPassword();
    await c.execute({ sql: `UPDATE team_users SET hash = ?, must_reset = 1, pw_version = pw_version + 1, ${stamp} WHERE email = ?`, args: [await hashPassword(temp), email] });
  } else if (action === "disable" || action === "enable") {
    if (action === "disable" && row.role === "admin") {
      const admins = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM team_users WHERE role = 'admin' AND disabled = 0"))?.n ?? 0);
      if (admins <= 1) return error(400, "Keep at least one active admin.");
    }
    await c.execute({ sql: `UPDATE team_users SET disabled = ?, pw_version = pw_version + 1 WHERE email = ?`, args: [action === "disable" ? 1 : 0, email] });
  } else if (action === "make-admin" || action === "make-member") {
    await c.execute({ sql: `UPDATE team_users SET role = ? WHERE email = ?`, args: [action === "make-admin" ? "admin" : "member", email] });
  } else {
    return error(400, "Unknown action.");
  }
  if (!isAction(action)) return error(400, "Unknown action.");
  await logEvent(c, "info", "team member " + action, { email, by: user.email, ...(scopes ? { scopes } : {}) });
  return json({ ok: true, email, action, ...(temp ? { temporaryPassword: temp } : {}), ...(scopes ? { scopes } : {}) } satisfies MemberUpdated);
}
