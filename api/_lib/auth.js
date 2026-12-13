// Team sign-in.
//
// Team members live in the team_users table with scrypt password hashes.
// Nobody needs a terminal to set this up:
//   1. In Vercel, set BREAKGLASS_PASSWORD (16 or more characters) and SESSION_SECRET.
//   2. Open /studio and sign in with the name "breakglass" and that password.
//   3. The app forces a new password at once and stores only its hash. The Vercel value then stops working.
//   4. Locked out? Change BREAKGLASS_PASSWORD in Vercel: the new value works once, again forcing a new password.
// Admins add team members from /studio; each gets a temporary password that must be changed at first sign-in.
//
// Sessions are signed cookies (SESSION_SECRET). Every request re-checks the database, so a disabled person,
// a changed password or signing out ends existing sessions straight away, on every device.
//
// Passwords: scrypt with N=2^17, r=8, p=1 (OWASP's recommendation), stored as scrypt2$17$salt$key.
// Hashes in the older default format (N=2^14) still work and are upgraded at the next sign-in.
// Enumerator codes use the lighter setting: a code is checked against each enumerator of a form.
import { scrypt, randomBytes, randomInt, timingSafeEqual, createHmac, createHash } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const COOKIE = "sv_session";
const SESSION_DAYS = 14;
export const BREAKGLASS = "breakglass";
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 256;
export const TEMP_DAYS = 7; // temporary passwords from an admin stop working after this
const LOG_N = 17;
const MAXMEM = 256 * 1024 * 1024;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("base64url");
  const key = await scryptAsync(String(password), salt, 32, { N: 2 ** LOG_N, r: 8, p: 1, maxmem: MAXMEM });
  return `scrypt2$${LOG_N}$${salt}$${key.toString("base64url")}`;
}

// Enumerator codes: the older, lighter scrypt setting (see above).
export async function hashCode(code) {
  const salt = randomBytes(16).toString("base64url");
  const key = await scryptAsync(String(code), salt, 32);
  return `scrypt$${salt}$${key.toString("base64url")}`;
}

export async function checkPassword(password, stored) {
  const parts = String(stored || "").split("$");
  let salt, expected, opts = {};
  if (parts[0] === "scrypt" && parts.length === 3) [, salt, expected] = parts;
  else if (parts[0] === "scrypt2" && parts.length === 4 && /^(1[4-9]|20)$/.test(parts[1])) {
    [, , salt, expected] = parts;
    opts = { N: 2 ** Number(parts[1]), r: 8, p: 1, maxmem: MAXMEM };
  } else return false;
  if (!salt || !expected) return false;
  const key = await scryptAsync(String(password), salt, 32, opts);
  const want = Buffer.from(expected, "base64url");
  return want.length === key.length && timingSafeEqual(want, key);
}
export const checkCode = checkPassword;
export const needsRehash = (stored) => !String(stored || "").startsWith(`scrypt2$${LOG_N}$`);

export const sameText = (a, b) => {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};

export const fingerprint = (value) => createHash("sha256").update("breakglass:" + value).digest("base64url");

// Easy-to-read temporary password: 4 groups of 4, no look-alike characters.
export function temporaryPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("");
  return [group(), group(), group(), group()].join("-");
}

export function passwordProblem(next, { current, email } = {}) {
  const p = String(next || "");
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (p.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  if (/^(.)\1+$/.test(p) || COMMON.some((w) => p.toLowerCase().replace(/[^a-z0-9]/g, "").startsWith(w))) return "That password is too easy to guess. A short sentence works well.";
  if (current && p === current) return "Choose a password different from the current one.";
  if (email && p.toLowerCase().includes(String(email).toLowerCase().split("@")[0])) return "Don't include your name or email in the password.";
  if (process.env.BREAKGLASS_PASSWORD && p === process.env.BREAKGLASS_PASSWORD) return "Choose a password that's different from the setup password.";
  return null;
}

// The start of the most common long passwords, so "password1234" and "123456789012" are refused.
const COMMON = ["password", "123456789", "qwertyuiop", "abcdefghijkl", "iloveyou", "letmein", "welcome", "subvators", "changeme", "admin"];

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  return s;
}

// Each kind of signed value has its own purpose in the signature, so a phone token can never pass as a
// session cookie, or the other way round.
const sign = (purpose, data) => createHmac("sha256", secret()).update(purpose + "\u0000" + data).digest("base64url");
function verify(purpose, raw) {
  const [payload, mac] = String(raw || "").split(".");
  if (!payload || !mac) return null;
  const good = Buffer.from(sign(purpose, payload));
  const given = Buffer.from(mac);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data && typeof data === "object" && data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export function makeSessionCookie(user, secure = true) {
  const payload = Buffer.from(JSON.stringify({ email: user.email, pv: Number(user.pw_version), exp: Date.now() + SESSION_DAYS * 864e5 })).toString("base64url");
  return `${COOKIE}=${payload}.${sign("session", payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(secure = true) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

function readCookie(request) {
  const cookie = request.headers.get("cookie") || "";
  const raw = cookie.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const data = verify("session", raw.slice(COOKIE.length + 1));
  return data && typeof data.email === "string" ? data : null;
}

// Returns {email, name, role, mustReset} for a valid session, otherwise null.
export async function readSession(request, client) {
  const data = readCookie(request);
  if (!data) return null;
  const row = (await client.execute({ sql: "SELECT email, name, role, must_reset, pw_version, disabled FROM team_users WHERE email = ?", args: [data.email] })).rows[0];
  if (!row || Number(row.disabled) || Number(row.pw_version) !== Number(data.pv)) return null;
  return { email: row.email, name: row.name, role: row.role, mustReset: Boolean(Number(row.must_reset)) };
}

// For API functions: the signed-in person, refusing anyone who still has to change their password.
export async function requireUser(request, client, { admin = false } = {}) {
  const user = await readSession(request, client);
  if (!user) return { fail: [401, "Please sign in."] };
  if (user.mustReset) return { fail: [403, "Choose a new password first."] };
  if (admin && user.role !== "admin") return { fail: [403, "Only admins can do this."] };
  return { user };
}

// Signed tokens for enumerator phones (kept in the phone's storage, sent as "Authorization: Bearer ...").
export function signToken(data, days = 30) {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + days * 864e5 })).toString("base64url");
  return `${payload}.${sign("phone", payload)}`;
}

export function readToken(request) {
  return verify("phone", (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
}

// Short codes for enumerators: 3+3 characters, no look-alikes, e.g. "kx4-29p".
export function enumeratorCode() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const part = () => Array.from({ length: 3 }, () => abc[randomInt(abc.length)]).join("");
  return `${part()}-${part()}`;
}
