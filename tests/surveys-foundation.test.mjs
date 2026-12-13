// Step 1 tests: migrations, health check, break-glass admin, forced password change, team management.
// Run with: npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-test-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0001";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { MIGRATIONS } = await import("../api/_lib/migrations.js");
const health = await import("../api/_routes/health.js");
const login = await import("../api/_routes/auth/login.js");
const me = await import("../api/_routes/auth/me.js");
const logout = await import("../api/_routes/auth/logout.js");
const password = await import("../api/_routes/auth/password.js");
const team = await import("../api/_routes/team/index.js");
const update = await import("../api/_routes/team/update.js");
const backup = await import("../api/_routes/team/backup.js");

after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const base = "https://subvators.test";
let ip = 1;
const req = (path, body, cookie, fixedIp) => new Request(base + path, {
  method: body === undefined ? "GET" : "POST",
  body: body === undefined ? undefined : JSON.stringify(body),
  headers: { "content-type": "application/json", "x-forwarded-for": fixedIp || `203.0.113.${ip++}`, ...(cookie ? { cookie } : {}) },
});
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const signIn = (email, pw) => login.POST(req("/api/auth/login", { email, password: pw }));

test("health check applies every migration", async () => {
  const res = await health.GET(req("/api/health"));
  assert.equal(res.status, 200);
  const h = await res.json();
  assert.match(h.databaseId, /^[0-9a-f]{8}$/);
  assert.match(h.since, /^\d{4}-\d\d-\d\dT/);
  assert.equal(h.pinned, false);
  assert.deepEqual(h.regions, { database: "local file", functions: "local" });
  delete h.databaseId; delete h.since; delete h.pinned; delete h.warnings; delete h.regions;
  assert.deepEqual(h, { ok: true, database: "reachable", schema: MIGRATIONS.length, expected: MIGRATIONS.length, problems: [] });
  const c = await db();
  const tables = (await c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => r.name);
  for (const t of ["forms", "form_versions", "enumerators", "responses", "team_users", "login_attempts", "app_log"]) assert.ok(tables.includes(t), t);
  resetForTests();
  await health.GET(req("/api/health"));
  assert.equal(Number((await (await db()).execute("SELECT COUNT(*) AS n FROM _migrations")).rows[0].n), MIGRATIONS.length);
});

let adminCookie;

test("break-glass: the Vercel password works once and forces a new password", async () => {
  const first = await signIn("breakglass", process.env.BREAKGLASS_PASSWORD);
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.mustReset, true);
  assert.match(first.headers.get("set-cookie"), /HttpOnly.*SameSite=Lax.*Secure|HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);

  // Until the password is changed, nothing else is allowed.
  const blocked = await team.GET(req("/api/team", undefined, cookieOf(first)));
  assert.equal(blocked.status, 403);

  // Weak or reused passwords are refused.
  const weak = await password.POST(req("/api/auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "short" }, cookieOf(first)));
  assert.equal(weak.status, 400);
  const reuse = await password.POST(req("/api/auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: process.env.BREAKGLASS_PASSWORD }, cookieOf(first)));
  assert.equal(reuse.status, 400);

  const changed = await password.POST(req("/api/auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }, cookieOf(first)));
  assert.equal(changed.status, 200);
  adminCookie = cookieOf(changed);

  // The old session no longer works, the Vercel value no longer works, the new password does.
  assert.equal((await me.GET(req("/api/auth/me", undefined, cookieOf(first)))).status, 401);
  assert.equal((await signIn("breakglass", process.env.BREAKGLASS_PASSWORD)).status, 401);
  const again = await signIn("breakglass", "a long new admin passphrase");
  assert.equal(again.status, 200);
  assert.equal((await again.json()).mustReset, false);
});

test("break-glass recovery: changing the Vercel value works once more", async () => {
  process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0002";
  const res = await signIn("breakglass", "vercel-breakglass-value-0002");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).mustReset, true);
  const changed = await password.POST(req("/api/auth/password", { current: "vercel-breakglass-value-0002", next: "another long admin passphrase" }, cookieOf(res)));
  assert.equal(changed.status, 200);
  adminCookie = cookieOf(changed);
  // The earlier password no longer works after recovery.
  assert.equal((await signIn("breakglass", "a long new admin passphrase")).status, 401);
});

test("a short Vercel value is never accepted", async () => {
  const saved = process.env.BREAKGLASS_PASSWORD;
  process.env.BREAKGLASS_PASSWORD = "too-short";
  assert.equal((await signIn("breakglass", "too-short")).status, 401);
  process.env.BREAKGLASS_PASSWORD = saved;
});

test("admins add members, who must change their temporary password", async () => {
  const add = await team.POST(req("/api/team", { name: "Lucy Den Teuling", email: "Lucy@Example.org", role: "admin" }, adminCookie));
  assert.equal(add.status, 201);
  const { temporaryPassword } = await add.json();
  assert.match(temporaryPassword, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.equal((await team.POST(req("/api/team", { name: "Lucy", email: "lucy@example.org" }, adminCookie))).status, 409);

  const first = await signIn("lucy@example.org", temporaryPassword);
  assert.equal((await first.json()).mustReset, true);
  const changed = await password.POST(req("/api/auth/password", { current: temporaryPassword, next: "green hills of yumbe" }, cookieOf(first)));
  assert.equal(changed.status, 200);
  const list = await team.GET(req("/api/team", undefined, cookieOf(changed)));
  assert.equal(list.status, 200);
  assert.equal((await list.json()).members.length, 2);
});

test("members cannot manage the team", async () => {
  const add = await team.POST(req("/api/team", { name: "Field Lead", email: "lead@example.org" }, adminCookie));
  const { temporaryPassword } = await add.json();
  const first = await signIn("lead@example.org", temporaryPassword);
  const changed = await password.POST(req("/api/auth/password", { current: temporaryPassword, next: "a sensible member passphrase" }, cookieOf(first)));
  assert.equal((await team.GET(req("/api/team", undefined, cookieOf(changed)))).status, 403);
});

test("reset and disable end existing sessions at once", async () => {
  const s = await signIn("lead@example.org", "a sensible member passphrase");
  const cookie = cookieOf(s);
  const r = await update.POST(req("/api/team/update", { email: "lead@example.org", action: "reset" }, adminCookie));
  assert.equal(r.status, 200);
  const { temporaryPassword } = await r.json();
  assert.equal((await me.GET(req("/api/auth/me", undefined, cookie))).status, 401);
  assert.equal((await signIn("lead@example.org", "a sensible member passphrase")).status, 401);
  assert.equal((await (await signIn("lead@example.org", temporaryPassword)).json()).mustReset, true);

  assert.equal((await update.POST(req("/api/team/update", { email: "lead@example.org", action: "disable" }, adminCookie))).status, 200);
  assert.equal((await signIn("lead@example.org", temporaryPassword)).status, 401);
});

test("admins cannot lock themselves out", async () => {
  const self = await update.POST(req("/api/team/update", { email: "breakglass", action: "make-member" }, adminCookie));
  assert.equal(self.status, 400);
  const selfDisable = await update.POST(req("/api/team/update", { email: "breakglass", action: "disable" }, adminCookie));
  assert.equal(selfDisable.status, 400);
});

test("tampered cookies are refused", async () => {
  const [name, value] = adminCookie.split("=");
  const [, mac] = value.split(".");
  const forged = Buffer.from(JSON.stringify({ email: "breakglass", pv: 99, exp: Date.now() + 1e9 })).toString("base64url");
  assert.equal((await me.GET(req("/api/auth/me", undefined, `${name}=${forged}.${mac}`))).status, 401);
});

test("wrong passwords get the same answer for known and unknown people, and repeats are slowed", async () => {
  const a = await signIn("lucy@example.org", "wrong password here");
  const b = await signIn("nobody@example.org", "wrong password here");
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal((await a.json()).error, (await b.json()).error);
  let last;
  for (let i = 0; i < 9; i++) last = await login.POST(req("/api/auth/login", { email: "lucy@example.org", password: "nope nope nope" }, null, "198.51.100.9"));
  assert.equal(last.status, 429);
});

test("sign-out clears the cookie", async () => {
  const out = await logout.POST(req("/api/auth/logout", {}));
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
});

test("AI status needs a signed-in team member and reports a missing key plainly", async () => {
  const ai = await import("../api/_routes/ai/status.js");
  assert.equal((await ai.GET(req("/api/ai/status"))).status, 401);
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const res = await ai.GET(req("/api/ai/status", undefined, adminCookie));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: false, reason: "ANTHROPIC_API_KEY is not set for this deployment." });
  if (saved) process.env.ANTHROPIC_API_KEY = saved;
});

test("a missing or short Vercel setting is named in plain words instead of a bare server error", async () => {
  const saved = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "too-short";
  try {
    const res = await signIn("breakglass", "anything-at-all-123");
    // A wrong password still gets the normal answer; the setting only matters once a cookie is made.
    assert.equal(res.status, 401);
    const h = await health.GET(req("/api/health"));
    assert.equal(h.status, 503);
    const body = await h.json();
    assert.match(body.problems.join(" "), /SESSION_SECRET is 9 characters; it needs at least 32/);
    assert.ok(!JSON.stringify(body).includes("too-short"), "values are never shown");
  } finally { process.env.SESSION_SECRET = saved; }
});

test("updates never remove data: migrations only add, and admins can see and download what is stored", async () => {
  for (const m of MIGRATIONS) for (const sql of m.sql) {
    const text = typeof sql === "string" ? sql : sql.sql;
    assert.doesNotMatch(text, /\b(DROP\s+TABLE|DELETE\s+FROM|DROP\s+COLUMN|TRUNCATE)\b/i, `migration ${m.id} must not remove data`);
  }
  assert.equal((await backup.GET(req("/api/team/backup"))).status, 401);
  const res = await backup.GET(req("/api/team/backup", undefined, adminCookie));
  assert.equal(res.status, 200);
  const d = await res.json();
  for (const k of ["forms", "answers", "testAnswers", "since"]) assert.ok(k in d, k);
  const dl = await backup.GET(req("/api/team/backup?download=1", undefined, adminCookie));
  assert.match(dl.headers.get("content-disposition"), /attachment; filename="subvators-backup-/);
  const file = await dl.json();
  assert.equal(file.kind, "subvators-backup");
  assert.ok(Array.isArray(file.tables.responses) && Array.isArray(file.tables.forms));
  const text = JSON.stringify(file);
  assert.ok(!/scrypt/.test(text) && !text.includes("code_hash"), "no password or code hashes in a backup");
});

test("server functions run in Dublin, next to the database in AWS Ireland (eu-west-1)", async () => {
  const { readFileSync } = await import("node:fs");
  const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  assert.deepEqual(cfg.regions, ["dub1"]);
  for (const f of Object.values(cfg.functions || {})) assert.ok(!f.regions || JSON.stringify(f.regions) === '["dub1"]', "no function overrides the region");
  const { databaseRegion } = await import("../api/_lib/db.js");
  assert.equal(databaseRegion({ TURSO_DATABASE_URL: "libsql://x-y.aws-eu-west-1.turso.io" }), "aws-eu-west-1");
  assert.equal(databaseRegion({ TURSO_DATABASE_URL: "libsql://x-y.turso.io" }), "not in the address");
});
