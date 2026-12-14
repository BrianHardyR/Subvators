// POST /api/auth/password {current, next} - change your own password (required after a temporary one).
import { db, one } from "../../_lib/db.js";
import { checkPassword, hashPassword, makeSessionCookie, passwordProblem, readSession } from "../../_lib/auth.js";
import { json, error, readJson, isSecure, logEvent } from "../../_lib/http.js";
import type { PasswordReply } from "../../../shared/api/auth.js";

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await readSession(request, c);
  if (!user) return error(401, "Please sign in.");
  // Wrong guesses of the current password are limited like sign-ins (8 in 15 minutes).
  const key = "pw|" + user.email;
  const since = new Date(Date.now() - 15 * 60e3).toISOString();
  const recent = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?", [key, since]))?.n ?? 0);
  if (recent >= 8) return error(429, "Too many attempts. Try again in 15 minutes.");
  const row = await one<{ hash: string }>(c, "SELECT hash FROM team_users WHERE email = ?", [user.email]);
  const current = String(body.current || "");
  if (!(await checkPassword(current.slice(0, 1024), row?.hash))) {
    await c.execute({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [key] });
    return error(400, "Your current password isn't right.");
  }
  await c.execute({ sql: "DELETE FROM login_attempts WHERE key = ?", args: [key] });
  const problem = passwordProblem(body.next, { current, email: user.email });
  if (problem) return error(400, problem);
  const next = String(body.next);
  await c.execute({
    sql: `UPDATE team_users SET hash = ?, must_reset = 0, pw_version = pw_version + 1,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE email = ?`,
    args: [await hashPassword(next), user.email],
  });
  const fresh = await one<{ pw_version: number }>(c, "SELECT pw_version FROM team_users WHERE email = ?", [user.email]);
  await logEvent(c, "info", "password changed", { email: user.email });
  return json({ ok: true, email: user.email, name: user.name, role: user.role, scopes: user.scopes, mustReset: false } satisfies PasswordReply, 200,
    { "set-cookie": makeSessionCookie({ email: user.email, pw_version: fresh?.pw_version ?? 0 }, isSecure(request)) });
}
