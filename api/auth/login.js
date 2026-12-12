// POST /api/auth/login {email, password} - team sign-in. Slows down repeated failures.
import { db } from "../_lib/db.js";
import { checkPassword, makeSessionCookie, teamUsers } from "../_lib/auth.js";
import { json, error, readJson, isSecure, clientKey, logEvent } from "../_lib/http.js";

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 8;

export async function POST(request) {
  let body;
  try { body = await readJson(request, 10_000); } catch (err) { return error(err.status || 400, err.message); }
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return error(400, "Enter your email and password.");

  const c = await db();
  const key = clientKey(request) + "|" + email;
  const since = new Date(Date.now() - WINDOW_MINUTES * 60e3).toISOString();
  const recent = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?", args: [key, since] })).rows[0].n);
  if (recent >= MAX_FAILURES) return error(429, `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.`);

  const user = teamUsers().find((u) => u.email.toLowerCase() === email);
  const ok = user ? await checkPassword(password, user.hash) : await checkPassword(password, "scrypt$x$x").then(() => false);
  if (!ok) {
    await c.execute({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [key] });
    await logEvent(c, "warn", "failed sign-in", { email });
    return error(401, "That email and password don't match.");
  }
  await c.execute({ sql: "DELETE FROM login_attempts WHERE key = ? OR at < ?", args: [key, since] });
  return json({ email: user.email, name: user.name || user.email }, 200, { "set-cookie": makeSessionCookie(user, isSecure(request)) });
}
