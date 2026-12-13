// POST /api/team/update {email, action: "reset" | "disable" | "enable" | "make-admin" | "make-member"} (admins only)
// "reset" returns a new temporary password, shown once.
import { db } from "../../_lib/db.js";
import { BREAKGLASS, hashPassword, requireUser, temporaryPassword } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c, { admin: true });
  if (fail) return error(...fail);
  const email = String(body.email || "").trim().toLowerCase();
  const action = String(body.action || "");
  const row = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [email] })).rows[0];
  if (!row) return error(404, "No team member with that email.");
  if (email === BREAKGLASS && action !== "disable" && action !== "enable") return error(400, "The setup account can only be switched on or off here. Its password is changed in the website's settings.");
  if (email === user.email && action !== "reset") return error(400, "You can't change your own access. Ask another admin.");
  const stamp = "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  let temp = null;
  if (action === "reset") {
    temp = temporaryPassword();
    await c.execute({ sql: `UPDATE team_users SET hash = ?, must_reset = 1, pw_version = pw_version + 1, ${stamp} WHERE email = ?`, args: [await hashPassword(temp), email] });
  } else if (action === "disable" || action === "enable") {
    if (action === "disable" && row.role === "admin") {
      const admins = Number((await c.execute("SELECT COUNT(*) AS n FROM team_users WHERE role = 'admin' AND disabled = 0")).rows[0].n);
      if (admins <= 1) return error(400, "Keep at least one active admin.");
    }
    await c.execute({ sql: `UPDATE team_users SET disabled = ?, pw_version = pw_version + 1, ${stamp} WHERE email = ?`, args: [action === "disable" ? 1 : 0, email] });
  } else if (action === "make-admin" || action === "make-member") {
    await c.execute({ sql: `UPDATE team_users SET role = ?, ${stamp} WHERE email = ?`, args: [action === "make-admin" ? "admin" : "member", email] });
  } else {
    return error(400, "Unknown action.");
  }
  await logEvent(c, "info", "team member " + action, { email, by: user.email });
  return json({ ok: true, email, action, ...(temp ? { temporaryPassword: temp } : {}) });
}
