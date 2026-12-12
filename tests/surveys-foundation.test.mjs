// Step 1 tests: migrations, health check, team sign-in. Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-test-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
delete process.env.TURSO_DATABASE_URL;

const { hashPassword } = await import("../api/_lib/auth.js");
const { db, resetForTests } = await import("../api/_lib/db.js");
const health = await import("../api/health.js");
const login = await import("../api/auth/login.js");
const me = await import("../api/auth/me.js");
const logout = await import("../api/auth/logout.js");

const base = "https://subvators.test";
const post = (path, body, headers = {}) => new Request(base + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.5", ...headers } });
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];

before(async () => {
  process.env.TEAM_USERS = JSON.stringify([{ email: "lucy@example.org", name: "Lucy", hash: await hashPassword("correct horse battery") }]);
});
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

test("health check creates every table and reports the schema version", async () => {
  const res = await health.GET(new Request(base + "/api/health"));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, database: "reachable", schema: 1, expected: 1 });
  const c = await db();
  const tables = (await c.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).rows.map((r) => r.name);
  for (const t of ["forms", "form_versions", "enumerators", "responses", "login_attempts", "app_log", "_migrations"]) assert.ok(tables.includes(t), t);
});

test("migrations are applied once only", async () => {
  resetForTests();
  await health.GET(new Request(base + "/api/health"));
  const c = await db();
  assert.equal(Number((await c.execute("SELECT COUNT(*) AS n FROM _migrations")).rows[0].n), 1);
});

test("sign-in works, the session is recognised, and sign-out clears it", async () => {
  const res = await login.POST(post("/api/auth/login", { email: "Lucy@Example.org", password: "correct horse battery" }));
  assert.equal(res.status, 200);
  const setCookie = res.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /Secure/); assert.match(setCookie, /SameSite=Lax/);
  const who = await me.GET(new Request(base + "/api/auth/me", { headers: { cookie: cookieOf(res) } }));
  assert.equal(who.status, 200);
  assert.equal((await who.json()).name, "Lucy");
  const out = await logout.POST(new Request(base + "/api/auth/logout", { method: "POST" }));
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
});

test("wrong passwords and unknown people are refused with the same message", async () => {
  const a = await login.POST(post("/api/auth/login", { email: "lucy@example.org", password: "wrong" }));
  const b = await login.POST(post("/api/auth/login", { email: "nobody@example.org", password: "wrong" }));
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal((await a.json()).error, (await b.json()).error);
});

test("a tampered or expired cookie is not accepted", async () => {
  const res = await login.POST(post("/api/auth/login", { email: "lucy@example.org", password: "correct horse battery" }));
  const [name, value] = cookieOf(res).split("=");
  const [payload, mac] = value.split(".");
  const forged = Buffer.from(JSON.stringify({ email: "lucy@example.org", name: "Lucy", exp: Date.now() + 1e9 })).toString("base64url");
  const r1 = await me.GET(new Request(base + "/api/auth/me", { headers: { cookie: `${name}=${forged}.${mac}` } }));
  assert.equal(r1.status, 401);
  const r2 = await me.GET(new Request(base + "/api/auth/me", { headers: { cookie: `${name}=${payload}.x${mac.slice(1)}` } }));
  assert.equal(r2.status, 401);
});

test("someone removed from the team loses access straight away", async () => {
  const res = await login.POST(post("/api/auth/login", { email: "lucy@example.org", password: "correct horse battery" }));
  const saved = process.env.TEAM_USERS;
  process.env.TEAM_USERS = "[]";
  const r = await me.GET(new Request(base + "/api/auth/me", { headers: { cookie: cookieOf(res) } }));
  process.env.TEAM_USERS = saved;
  assert.equal(r.status, 401);
});

test("repeated failures are slowed down", async () => {
  const req = () => post("/api/auth/login", { email: "lucy@example.org", password: "nope" }, { "x-forwarded-for": "198.51.100.9" });
  let last;
  for (let i = 0; i < 9; i++) last = await login.POST(req());
  assert.equal(last.status, 429);
});
