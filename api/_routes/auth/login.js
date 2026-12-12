// POST /api/auth/login {email, password} - team sign-in, including the break-glass admin.
import { db } from "../../_lib/db.js";
import { BREAKGLASS, checkPassword, fingerprint, hashPassword, makeSessionCookie, sameText } from "../../_lib/auth.js";
import { json, error, readJson, isSecure, clientKey, logEvent } from "../../_lib/http.js";
import { explainCrash } from "../../_lib/setup.js";

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 8;
const DUMMY = "scrypt$cGFkZGluZ3BhZGRpbmc$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function POST(request) {
  try { return await signIn(request); } catch (err) {
    console.error("sign-in failed", err);
    return error(500, explainCrash(err));
  }
}

async function signIn(request) {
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

  let row = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [email] })).rows[0];
  let ok = false;

  if (email === BREAKGLASS) {
    const envPassword = process.env.BREAKGLASS_PASSWORD || "";
    const fresh = envPassword.length >= 16 && (!row || row.env_fingerprint !== fingerprint(envPassword));
    if (fresh && sameText(password, envPassword)) {
      // First use, or the Vercel value was changed to recover access: accept it once, force a new password.
      const hash = await hashPassword(envPassword);
      await c.execute({
        sql: `INSERT INTO team_users (email, name, role, hash, must_reset, env_fingerprint, created_by)
              VALUES (?, 'Break-glass admin', 'admin', ?, 1, ?, 'vercel')
              ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, must_reset = 1, disabled = 0, role = 'admin',
                env_fingerprint = excluded.env_fingerprint, pw_version = pw_version + 1,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
        args: [BREAKGLASS, hash, fingerprint(envPassword)],
      });
      row = (await c.execute({ sql: "SELECT * FROM team_users WHERE email = ?", args: [email] })).rows[0];
      await logEvent(c, "warn", "break-glass password from Vercel used", {});
      ok = true;
    }
  }
  if (!ok) ok = row && !Number(row.disabled) ? await checkPassword(password, row.hash) : await checkPassword(password, DUMMY).then(() => false);

  if (!ok) {
    await c.execute({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [key] });
    await logEvent(c, "warn", "failed sign-in", { email });
    return error(401, "That email and password don't match.");
  }
  await c.execute({ sql: "DELETE FROM login_attempts WHERE key = ? OR at < ?", args: [key, since] });
  return json(
    { email: row.email, name: row.name, role: row.role, mustReset: Boolean(Number(row.must_reset)) },
    200, { "set-cookie": makeSessionCookie(row, isSecure(request)) },
  );
}
