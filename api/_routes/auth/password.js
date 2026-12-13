// POST /api/auth/password {current, next} - change your own password (required after a temporary one).
import { db } from "../../_lib/db.js";
import { checkPassword, hashPassword, makeSessionCookie, passwordProblem, readSession } from "../../_lib/auth.js";
import { json, error, readJson, isSecure, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const user = await readSession(request, c);
  if (!user) return error(401, "Please sign in.");
  // Wrong guesses of the current password are limited like sign-ins (8 in 15 minutes).
  const key = "pw|" + user.email;
  const since = new Date(Date.now() - 15 * 60e3).toISOString();
  const recent = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?", args: [key, since] })).rows[0].n);
  if (recent >= 8) return error(429, "Too many attempts. Try again in 15 minutes.");
  const row = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [user.email] })).rows[0];
  if (!(await checkPassword(String(body.current || "").slice(0, 1024), row.hash))) {
    await c.execute({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [key] });
    return error(400, "Your current password isn't right.");
  }
  await c.execute({ sql: "DELETE FROM login_attempts WHERE key = ?", args: [key] });
  const problem = passwordProblem(body.next, { current: body.current, email: user.email });
  if (problem) return error(400, problem);
  await c.execute({
    sql: `UPDATE team_users SET hash = ?, must_reset = 0, pw_version = pw_version + 1,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE email = ?`,
    args: [await hashPassword(body.next), user.email],
  });
  const fresh = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [user.email] })).rows[0];
  await logEvent(c, "info", "password changed", { email: user.email });
  return json({ ok: true, email: fresh.email, name: fresh.name, role: fresh.role, mustReset: false }, 200, { "set-cookie": makeSessionCookie(fresh, isSecure(request)) });
}
