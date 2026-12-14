// Team sign-in.
//
// Team members live in the team_users table with scrypt password hashes.
// Nobody needs a terminal to set this up:
//   1. In Vercel, set BREAKGLASS_PASSWORD (16 or more characters) and SESSION_SECRET.
//   2. Open /studio and sign in with the name "breakglass" and that password.
//   3. The app forces a new password at once and stores only its hash. The Vercel value then stops working.
//   4. Locked out? Change BREAKGLASS_PASSWORD in Vercel: the new value works once, again forcing a new password.
// Admins add team members from /studio; each gets a temporary password that must be changed at first sign-in.
// What each person can do is their scopes (shared/scopes.ts): admins have all of them, members the ones an
// admin gave them (or the defaults). Routes ask for a scope with requireUser(request, client, { scope }).
//
// Sessions are signed cookies (SESSION_SECRET). Every request re-checks the database, so a disabled person,
// a changed password or signing out ends existing sessions straight away, on every device.
//
// Passwords: scrypt with N=2^17, r=8, p=1 (OWASP's recommendation), stored as scrypt2$17$salt$key.
// Hashes in the older default format (N=2^14) still work and are upgraded at the next sign-in.
// Enumerator codes use the lighter setting; sign-in finds the matching row by its keyed code id first.
import { scrypt, randomBytes, randomInt, timingSafeEqual, createHmac, createHash } from "node:crypto";
import { promisify } from "node:util";
import type { Client } from "@libsql/client";
import { HttpError } from "./http.js";
import { one } from "./db.js";
import type { Role, SignedIn } from "../../shared/api/auth.js";
import { can, effectiveScopes, scopeInfo, type Scope } from "../../shared/scopes.js";

type ScryptOptions = { N?: number; r?: number; p?: number; maxmem?: number };
const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number, options?: ScryptOptions) => Promise<Buffer>;

export type { Role };
/** A signed-in team member. */
export type User = SignedIn;
const COOKIE = "sv_session";
const SESSION_DAYS = 14;
export const BREAKGLASS = "breakglass";
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 256;
export const TEMP_DAYS = 7; // temporary passwords from an admin stop working after this
const LOG_N = 17;
const MAXMEM = 256 * 1024 * 1024;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const key = await scryptAsync(String(password), salt, 32, { N: 2 ** LOG_N, r: 8, p: 1, maxmem: MAXMEM });
  return `scrypt2$${LOG_N}$${salt}$${key.toString("base64url")}`;
}

// Enumerator codes: the older, lighter scrypt setting (see above).
export async function hashCode(code: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const key = await scryptAsync(String(code), salt, 32);
  return `scrypt$${salt}$${key.toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const parts = String(stored || "").split("$");
  let salt: string | undefined, expected: string | undefined, opts: ScryptOptions = {};
  if (parts[0] === "scrypt" && parts.length === 3) [, salt, expected] = parts;
  else if (parts[0] === "scrypt2" && parts.length === 4 && /^(1[4-9]|20)$/.test(parts[1] ?? "")) {
    [, , salt, expected] = parts;
    opts = { N: 2 ** Number(parts[1]), r: 8, p: 1, maxmem: MAXMEM };
  } else return false;
  if (!salt || !expected) return false;
  const key = await scryptAsync(String(password), salt, 32, opts);
  const want = Buffer.from(expected, "base64url");
  return want.length === key.length && timingSafeEqual(want, key);
}
export const checkCode = checkPassword;
export const needsRehash = (stored: string | null | undefined): boolean => !String(stored || "").startsWith(`scrypt2$${LOG_N}$`);

export const sameText = (a: string, b: string): boolean => {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
};

export const fingerprint = (value: string): string => createHash("sha256").update("breakglass:" + value).digest("base64url");

// Easy-to-read temporary password: 4 groups of 4, no look-alike characters.
export function temporaryPassword(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => abc.charAt(randomInt(abc.length))).join("");
  return [group(), group(), group(), group()].join("-");
}

export function passwordProblem(next: unknown, { current, email }: { current?: string; email?: string } = {}): string | null {
  const p = String(next || "");
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (p.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  if (/^(.)\1+$/.test(p) || COMMON.some((w) => p.toLowerCase().replace(/[^a-z0-9]/g, "").startsWith(w))) return "That password is too easy to guess. A short sentence works well.";
  if (current && p === current) return "Choose a password different from the current one.";
  if (email && p.toLowerCase().includes(String(email).toLowerCase().split("@")[0] ?? "")) return "Don't include your name or email in the password.";
  if (process.env.BREAKGLASS_PASSWORD && p === process.env.BREAKGLASS_PASSWORD) return "Choose a password that's different from the setup password.";
  return null;
}

// The start of the most common long passwords, so "password1234" and "123456789012" are refused.
const COMMON = ["password", "123456789", "qwertyuiop", "abcdefghijkl", "iloveyou", "letmein", "welcome", "subvators", "changeme", "admin"];

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  return s;
}

// Each kind of signed value has its own purpose in the signature, so a phone token can never pass as a
// session cookie, or the other way round.
type Signed = Record<string, unknown> & { exp: number };
const sign = (purpose: string, data: string): string => createHmac("sha256", secret()).update(purpose + "\u0000" + data).digest("base64url");
function verify(purpose: string, raw: string): Signed | null {
  const [payload, mac] = String(raw || "").split(".");
  if (!payload || !mac) return null;
  const good = Buffer.from(sign(purpose, payload));
  const given = Buffer.from(mac);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data && typeof data === "object" && typeof data.exp === "number" && data.exp > Date.now() ? (data as Signed) : null;
  } catch {
    return null;
  }
}

export function makeSessionCookie(user: { email: string; pw_version: number | string }, secure = true): string {
  const payload = Buffer.from(JSON.stringify({ email: user.email, pv: Number(user.pw_version), exp: Date.now() + SESSION_DAYS * 864e5 })).toString("base64url");
  return `${COOKIE}=${payload}.${sign("session", payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(secure = true): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

function readCookie(request: Request): { email: string; pv: number } | null {
  const cookie = request.headers.get("cookie") || "";
  const raw = cookie.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const data = verify("session", raw.slice(COOKIE.length + 1));
  return data && typeof data.email === "string" ? { email: data.email, pv: Number(data.pv) } : null;
}

// Returns {email, name, role, scopes, mustReset} for a valid session, otherwise null.
export async function readSession(request: Request, client: Client): Promise<User | null> {
  const data = readCookie(request);
  if (!data) return null;
  const row = await one<{ email: string; name: string; role: Role; scopes: string | null; must_reset: number; pw_version: number; disabled: number }>(client,
    "SELECT email, name, role, scopes, must_reset, pw_version, disabled FROM team_users WHERE email = ?", [data.email]);
  if (!row || Number(row.disabled) || Number(row.pw_version) !== Number(data.pv)) return null;
  return { email: row.email, name: row.name, role: row.role, scopes: effectiveScopes(row.role, row.scopes), mustReset: Boolean(Number(row.must_reset)) };
}

// For API functions: the signed-in person. Throws HttpError (answered by the router) when nobody is
// signed in, when they still have to change their password, or when the route needs a scope they don't
// have. A list of scopes means any one of them is enough (the forms list serves both Forms and Insights).
export async function requireUser(request: Request, client: Client, { scope }: { scope?: Scope | readonly Scope[] } = {}): Promise<User> {
  const user = await readSession(request, client);
  if (!user) throw new HttpError(401, "Please sign in.");
  if (user.mustReset) throw new HttpError(403, "Choose a new password first.");
  if (scope && !can(user, scope)) throw new HttpError(403, noAccess(scope));
  return user;
}

/** The refusal for a missing scope, naming what it is. */
export function noAccess(scope: Scope | readonly Scope[]): string {
  const first: Scope = typeof scope === "string" ? scope : scope[0] ?? "team";
  return first === "team" ? "Only admins can do this." : `You don't have access to ${scopeInfo(first).label}. Ask an admin if you need it.`;
}

// Signed tokens for enumerator phones (kept in the phone's storage, sent as "Authorization: Bearer ...").
export function signToken(data: Record<string, unknown>, days = 30): string {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + days * 864e5 })).toString("base64url");
  return `${payload}.${sign("phone", payload)}`;
}

// A short fingerprint of the code a phone signed in with, kept in its token. Replacing the code changes the
// fingerprint, so phones still holding the old code are signed out (a lost phone stops working).
export const codeKey = (codeHash: string): string => sign("code", codeHash).slice(0, 16);

// A code's lookup id: a keyed hash of the code itself, stored next to its scrypt hash so sign-in finds the
// one matching row instead of trying the code against every enumerator of the form. It starts with a tag
// of the key, so after SESSION_SECRET changes the old ids are recognised as stale and found the slow way
// (then stored again). A guess still needs the secret to be turned into an id, and the match is then
// checked with scrypt as before.
export const codeIdPrefix = (): string => sign("code-id-key", "").slice(0, 8) + ".";
export const codeId = (code: string): string => codeIdPrefix() + sign("code-id", code);

export function readToken(request: Request): Signed | null {
  return verify("phone", (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
}

// Short codes for enumerators: 3+3 characters, no look-alikes, e.g. "kx4-29p".
export function enumeratorCode(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const part = () => Array.from({ length: 3 }, () => abc.charAt(randomInt(abc.length))).join("");
  return `${part()}-${part()}`;
}

// The website's contact form carries a token saying when its page was made, signed with a key of its own
// purpose, so a message sent seconds after (a script) or from a copy days old can be told apart. The token
// holds nothing else: the homepage is one cached copy for everyone. Throws without SESSION_SECRET.
export function formToken(at = Date.now()): string {
  const t = Math.floor(at).toString(36);
  return `${t}.${sign("contact-form", t).slice(0, 22)}`;
}

/** When a contact form token was made (ms), or null when it isn't one of ours. */
export function formTokenTime(raw: unknown): number | null {
  const [t, mac] = String(raw ?? "").split(".");
  if (!t || !mac || !/^[0-9a-z]{1,12}$/.test(t)) return null;
  let good: string;
  try { good = sign("contact-form", t).slice(0, 22); } catch { return null; }
  const a = Buffer.from(good), b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const at = parseInt(t, 36);
  return Number.isFinite(at) ? at : null;
}
