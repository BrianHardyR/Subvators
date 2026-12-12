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
  const row = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [user.email] })).rows[0];
  if (!(await checkPassword(String(body.current || ""), row.hash))) return error(400, "Your current password isn't right.");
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
