// Team sign-in. Team members are listed in the TEAM_USERS environment variable as JSON:
//   [{"email": "lucy@example.org", "name": "Lucy", "hash": "scrypt$<salt>$<key>"}]
// Make a hash with: npm run team:hash -- "the password"
// Sessions are signed cookies (SESSION_SECRET), so no session table is needed.
import { scrypt, randomBytes, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const COOKIE = "sv_session";
const SESSION_DAYS = 14;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("base64url");
  const key = await scryptAsync(String(password), salt, 32);
  return `scrypt$${salt}$${key.toString("base64url")}`;
}

export async function checkPassword(password, stored) {
  const [kind, salt, expected] = String(stored || "").split("$");
  if (kind !== "scrypt" || !salt || !expected) return false;
  const key = await scryptAsync(String(password), salt, 32);
  const want = Buffer.from(expected, "base64url");
  return want.length === key.length && timingSafeEqual(want, key);
}

export function teamUsers() {
  try {
    const list = JSON.parse(process.env.TEAM_USERS || "[]");
    return Array.isArray(list) ? list.filter((u) => u && u.email && u.hash) : [];
  } catch {
    return [];
  }
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  return s;
}

const sign = (data) => createHmac("sha256", secret()).update(data).digest("base64url");

export function makeSessionCookie(user, secure = true) {
  const payload = Buffer.from(JSON.stringify({
    email: user.email, name: user.name || user.email, exp: Date.now() + SESSION_DAYS * 864e5,
  })).toString("base64url");
  const value = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(secure = true) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

// Returns {email, name} for a valid session, otherwise null.
export function readSession(request) {
  const cookie = request.headers.get("cookie") || "";
  const raw = cookie.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const [payload, mac] = raw.slice(COOKIE.length + 1).split(".");
  if (!payload || !mac) return null;
  const good = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!data.exp || data.exp < Date.now()) return null;
    // A person removed from TEAM_USERS loses access at once.
    return teamUsers().some((u) => u.email.toLowerCase() === String(data.email).toLowerCase())
      ? { email: data.email, name: data.name } : null;
  } catch {
    return null;
  }
}
