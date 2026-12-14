// POST /api/auth/login {email, password} - team sign-in, including the break-glass admin.
import { db, one } from "../../_lib/db.js";
import { randomBytes } from "node:crypto";
import type { Client } from "@libsql/client";
import { BREAKGLASS, TEMP_DAYS, checkPassword, fingerprint, hashPassword, makeSessionCookie, needsRehash, sameText } from "../../_lib/auth.js";
import { json, error, readJson, isSecure, clientKey, keyedHash, logEvent, pruneRateRows } from "../../_lib/http.js";
import { explainCrash } from "../../_lib/setup.js";
import type { Role, SignedIn } from "../../../shared/api/auth.js";
import { effectiveScopes } from "../../../shared/scopes.js";

type TeamUser = { email: string; name: string; role: Role; scopes: string | null; hash: string; must_reset: number; pw_version: number; disabled: number; env_fingerprint: string | null; updated_at: string };
const teamUser = (c: Client, email: string) => one<TeamUser>(c, "SELECT email, name, role, scopes, hash, must_reset, pw_version, disabled, env_fingerprint, updated_at FROM team_users WHERE email = ?", [email]);

// Failed sign-ins in the last 15 minutes are limited three ways: per address and account together,
// per account from anywhere (slow guessing from many addresses), and per address across accounts.
// The per-address limits are checked before the password. The per-account limit is checked after it, so
// a correct password still signs in: wrong guesses sent from elsewhere can't lock someone out of their
// own account. Past that limit, wrong passwords are answered "too many attempts" like the others.
const WINDOW_MINUTES = 15;
const LIMITS = { pair: 8, account: 20, address: 40 } as const;
// Unknown accounts still run a full-cost check, so timing doesn't reveal who has an account.
let dummy: Promise<string> | null = null;
const dummyHash = (): Promise<string> => (dummy ||= hashPassword(randomBytes(18).toString("base64url")));

export async function POST(request: Request): Promise<Response> {
  try { return await signIn(request); } catch (err) {
    console.error("sign-in failed", err);
    // The technical reason goes to the logs and /api/health; people signing in get plain words.
    console.error("setup:", explainCrash(err));
    return error(500, "Studio couldn't sign you in just now. Try again in a minute. If it keeps happening, ask whoever manages the website to check its settings.");
  }
}

async function signIn(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return error(400, "Enter your email and password.");

  if (password.length > 1024) return error(400, "That email and password don't match.");

  const c = await db();
  await pruneRateRows(c);
  // The typed email is kept in the limits' rows only as a keyed hash, like the address.
  const ip = clientKey(request), who = keyedHash("login-email", email);
  const key = ip + "|" + who;
  const keys: Record<keyof typeof LIMITS, string> = { pair: key, account: "acct|" + who, address: "addr|" + ip };
  const since = new Date(Date.now() - WINDOW_MINUTES * 60e3).toISOString();
  const over = async (kind: keyof typeof LIMITS): Promise<boolean> =>
    Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?", [keys[kind], since]))?.n ?? 0) >= LIMITS[kind];
  const tooMany = (): Response => error(429, `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.`);
  if (await over("pair") || await over("address")) return tooMany();

  let row = await teamUser(c, email);
  let ok = false, fromVercel = false;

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
      row = await teamUser(c, email);
      await logEvent(c, "warn", "break-glass password from Vercel used", {});
      ok = true; fromVercel = true;
    }
  }
  if (!ok) ok = row && !Number(row.disabled) ? await checkPassword(password, row.hash) : await checkPassword(password, await dummyHash()).then(() => false);

  if (!ok || !row) {
    const locked = await over("account");
    await c.batch(Object.values(keys).map((k) => ({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [k] })), "write");
    // An email that matches no account is not written down as typed (it may be a password typed in the
    // wrong box, or someone's private address): a keyed hash still shows repeated attempts at one name.
    await logEvent(c, "warn", "failed sign-in", row ? { email } : { unknownAccount: who });
    return locked ? tooMany() : error(401, "That email and password don't match.");
  }
  // A temporary password from an admin works for TEMP_DAYS only (the break-glass value is renewed in Vercel).
  const tempAge = Date.now() - Date.parse(row.updated_at);
  if (!fromVercel && email !== BREAKGLASS && Number(row.must_reset) && tempAge > TEMP_DAYS * 864e5) {
    return error(401, `This temporary password has expired (they last ${TEMP_DAYS} days). Ask an admin to reset it.`);
  }
  // Hashes made with the older, lighter setting are upgraded now that we have the password.
  if (!fromVercel && needsRehash(row.hash)) {
    await c.execute({ sql: "UPDATE team_users SET hash = ? WHERE email = ?", args: [await hashPassword(password), email] });
  }
  await c.execute({ sql: "DELETE FROM login_attempts WHERE key = ? OR at < ?", args: [key, since] });
  return json(
    { email: row.email, name: row.name, role: row.role, scopes: effectiveScopes(row.role, row.scopes), mustReset: Boolean(Number(row.must_reset)) } satisfies SignedIn,
    200, { "set-cookie": makeSessionCookie(row, isSecure(request)) },
  );
}
