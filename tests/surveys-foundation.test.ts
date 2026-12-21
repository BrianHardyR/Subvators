// Step 1 tests: migrations, health check, break-glass admin, forced password change, team management.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useTestDatabase, post, get, reply, errorOf, cookieOf, ADMIN_PASSWORD } from "./helpers.js";
import { db, all, one, resetForTests, databaseRegion } from "../api/_lib/db.js";
import { MIGRATIONS } from "../api/_lib/migrations.js";
import type { HealthReply } from "../shared/api/health.js";
import type { SignedIn } from "../shared/api/auth.js";
import type { MembersReply, MemberAdded, MemberUpdated, BackupSummary, Backup } from "../shared/api/team-members.js";
import type { AiStatusReply } from "../shared/api/ai.js";

useTestDatabase("test", { BREAKGLASS_PASSWORD: "vercel-breakglass-value-0001" });

const breakglass = (): string => process.env.BREAKGLASS_PASSWORD ?? "";
const signIn = (email: string, pw: string): Promise<Response> => post("auth/login", { email, password: pw });
const mustReset = async (res: Response): Promise<boolean> => (await reply<SignedIn>(res)).mustReset;
const setCookie = (res: Response): string => res.headers.get("set-cookie") ?? "";

test("health check applies every migration, and shows its details only to the team", async () => {
  // Anyone (the sign-in page on a new deployment) sees only whether it works and whether the setup needs fixing.
  const res = await get("health");
  assert.equal(res.status, 200);
  assert.deepEqual(await reply<HealthReply>(res), { ok: true, database: "hidden", setupProblem: false });
  const c = await db();
  const tables = (await all<{ name: string }>(c, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  for (const t of ["forms", "form_versions", "enumerators", "responses", "team_users", "login_attempts", "app_log"]) assert.ok(tables.includes(t), t);
  resetForTests();
  await get("health");
  assert.equal(Number((await one<{ n: number }>(await db(), "SELECT COUNT(*) AS n FROM _migrations"))?.n), MIGRATIONS.length);
});

let adminCookie = "";

test("break-glass: the Vercel password works once and forces a new password", async () => {
  const first = await signIn("breakglass", breakglass());
  assert.equal(first.status, 200);
  assert.match(setCookie(first), /HttpOnly.*SameSite=Lax.*Secure|HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);

  assert.equal(await mustReset(first), true);

  // Until the password is changed, nothing else is allowed.
  const blocked = await get("team", cookieOf(first));
  assert.equal(blocked.status, 403);

  // Weak or reused passwords are refused.
  const weak = await post("auth/password", { current: breakglass(), next: "short" }, cookieOf(first));
  assert.equal(weak.status, 400);
  const reuse = await post("auth/password", { current: breakglass(), next: breakglass() }, cookieOf(first));
  assert.equal(reuse.status, 400);

  const changed = await post("auth/password", { current: breakglass(), next: ADMIN_PASSWORD }, cookieOf(first));
  assert.equal(changed.status, 200);
  adminCookie = cookieOf(changed);

  // The old session no longer works, the Vercel value no longer works, the new password does.
  assert.equal((await get("auth/me", cookieOf(first))).status, 401);
  assert.equal((await signIn("breakglass", breakglass())).status, 401);
  const again = await signIn("breakglass", ADMIN_PASSWORD);
  assert.equal(again.status, 200);
  assert.equal(await mustReset(again), false);
});

test("health check details for a signed-in team member", async () => {
  const h = await reply<HealthReply>(await get("health", adminCookie));
  assert.ok(h.database === "reachable");
  const { databaseId, since, pinned, regions, warnings: _warnings, ...rest } = h;
  assert.match(databaseId, /^[0-9a-f]{8}$/);
  assert.match(since ?? "", /^\d{4}-\d\d-\d\dT/);
  assert.equal(pinned, false);
  assert.deepEqual(regions, { database: "local file", functions: "local" });
  assert.deepEqual(rest, { ok: true, database: "reachable", schema: MIGRATIONS.length, expected: MIGRATIONS.length, problems: [] });
});

test("break-glass recovery: changing the Vercel value works once more", async () => {
  process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0002";
  const res = await signIn("breakglass", "vercel-breakglass-value-0002");
  assert.equal(res.status, 200);
  assert.equal(await mustReset(res), true);
  const changed = await post("auth/password", { current: "vercel-breakglass-value-0002", next: "another long admin passphrase" }, cookieOf(res));
  assert.equal(changed.status, 200);
  adminCookie = cookieOf(changed);
  // The earlier password no longer works after recovery.
  assert.equal((await signIn("breakglass", ADMIN_PASSWORD)).status, 401);
});

test("a short Vercel value is never accepted", async () => {
  const saved = process.env.BREAKGLASS_PASSWORD;
  process.env.BREAKGLASS_PASSWORD = "too-short";
  assert.equal((await signIn("breakglass", "too-short")).status, 401);
  process.env.BREAKGLASS_PASSWORD = saved;
});

test("admins add members, who must change their temporary password", async () => {
  const add = await post("team", { name: "Lucy Den Teuling", email: "Lucy@Example.org", role: "admin" }, adminCookie);
  assert.equal(add.status, 201);
  const { temporaryPassword } = await reply<MemberAdded>(add);
  assert.match(temporaryPassword, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.equal((await post("team", { name: "Lucy", email: "lucy@example.org" }, adminCookie)).status, 409);

  const first = await signIn("lucy@example.org", temporaryPassword);
  assert.equal(await mustReset(first), true);
  const changed = await post("auth/password", { current: temporaryPassword, next: "green hills of yumbe" }, cookieOf(first));
  assert.equal(changed.status, 200);
  const list = await get("team", cookieOf(changed));
  assert.equal(list.status, 200);
  assert.equal((await reply<MembersReply>(list)).members.length, 2);
});

test("members cannot manage the team", async () => {
  const add = await post("team", { name: "Field Lead", email: "lead@example.org" }, adminCookie);
  const { temporaryPassword } = await reply<MemberAdded>(add);
  const first = await signIn("lead@example.org", temporaryPassword);
  const changed = await post("auth/password", { current: temporaryPassword, next: "a sensible member passphrase" }, cookieOf(first));
  assert.equal((await get("team", cookieOf(changed))).status, 403);
});

test("reset and disable end existing sessions at once", async () => {
  const s = await signIn("lead@example.org", "a sensible member passphrase");
  const cookie = cookieOf(s);
  const r = await post("team/update", { email: "lead@example.org", action: "reset" }, adminCookie);
  assert.equal(r.status, 200);
  const temporaryPassword = (await reply<MemberUpdated>(r)).temporaryPassword ?? "";
  assert.equal((await get("auth/me", cookie)).status, 401);
  assert.equal((await signIn("lead@example.org", "a sensible member passphrase")).status, 401);
  assert.equal(await mustReset(await signIn("lead@example.org", temporaryPassword)), true);

  assert.equal((await post("team/update", { email: "lead@example.org", action: "disable" }, adminCookie)).status, 200);
  assert.equal((await signIn("lead@example.org", temporaryPassword)).status, 401);
});

test("admins cannot lock themselves out", async () => {
  const self = await post("team/update", { email: "breakglass", action: "make-member" }, adminCookie);
  assert.equal(self.status, 400);
  const selfDisable = await post("team/update", { email: "breakglass", action: "disable" }, adminCookie);
  assert.equal(selfDisable.status, 400);
});

test("tampered cookies are refused", async () => {
  const [name, value = ""] = adminCookie.split("=");
  const [, mac] = value.split(".");
  const forged = Buffer.from(JSON.stringify({ email: "breakglass", pv: 99, exp: Date.now() + 1e9 })).toString("base64url");
  assert.equal((await get("auth/me", `${name}=${forged}.${mac}`)).status, 401);
});

test("wrong passwords get the same answer for known and unknown people, and repeats are slowed", async () => {
  const a = await signIn("lucy@example.org", "wrong password here");
  const b = await signIn("nobody@example.org", "wrong password here");
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(await errorOf(a), await errorOf(b));
  let last: Response | undefined;
  for (let i = 0; i < 9; i++) last = await post("auth/login", { email: "lucy@example.org", password: "nope nope nope" }, "", { "x-forwarded-for": "198.51.100.9" });
  assert.equal(last?.status, 429);
});

test("sign-out clears the cookie", async () => {
  const out = await post("auth/logout", {});
  assert.match(setCookie(out), /Max-Age=0/);
});

test("AI status needs a signed-in team member and reports a missing key plainly", async () => {
  assert.equal((await get("ai/status")).status, 401);
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const res = await get("ai/status", adminCookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await reply<AiStatusReply>(res), { ok: false, reason: "ANTHROPIC_API_KEY is not set for this deployment." });
  if (saved) process.env.ANTHROPIC_API_KEY = saved;
});

test("a missing or short Vercel setting is named in plain words instead of a bare server error", async () => {
  const saved = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "too-short";
  try {
    const res = await signIn("breakglass", "anything-at-all-123");
    // A wrong password still gets the normal answer; the setting only matters once a cookie is made.
    assert.equal(res.status, 401);
    const h = await get("health");
    assert.equal(h.status, 503);
    // Anyone asking learns only that the setup needs fixing; which setting is for the team and the logs.
    assert.deepEqual(await reply<HealthReply>(h), { ok: false, database: "hidden", setupProblem: true });
    const { setupProblems } = await import("../api/_lib/setup.js");
    const text = setupProblems().join(" ");
    assert.match(text, /SESSION_SECRET is 9 characters; it needs at least 32/);
    assert.ok(!text.includes("too-short"), "values are never shown");
  } finally { process.env.SESSION_SECRET = saved; }
});

test("updates never remove data: migrations only add, and admins can see and download what is stored", async () => {
  // The one exception: search_index holds only copies of texts kept elsewhere and refills itself, so it may be
  // made again (migration 19 widened which kinds it holds). Keeping an old copy would outlive deleted answers.
  const CACHES = /^DROP TABLE search_index$/;
  for (const m of MIGRATIONS) for (const sql of m.sql) {
    if (CACHES.test(sql.trim())) continue;
    assert.doesNotMatch(sql, /\b(DROP\s+TABLE|DELETE\s+FROM|DROP\s+COLUMN|TRUNCATE)\b/i, `migration ${m.id} must not remove data`);
  }
  assert.equal((await get("team/backup")).status, 401);
  const res = await get("team/backup", adminCookie);
  assert.equal(res.status, 200);
  const d = await reply<BackupSummary>(res);
  for (const k of ["forms", "answers", "testAnswers", "since"]) assert.ok(k in d, k);
  const dl = await get("team/backup?download=1", adminCookie);
  assert.match(dl.headers.get("content-disposition") ?? "", /attachment; filename="subvators-backup-/);
  const file = await reply<Backup>(dl);
  assert.equal(file.kind, "subvators-backup");
  assert.ok(Array.isArray(file.tables.responses) && Array.isArray(file.tables.forms));
  const text = JSON.stringify(file);
  assert.ok(!/scrypt/.test(text) && !text.includes("code_hash"), "no password or code hashes in a backup");
});

test("server functions run in Dublin, next to the database in AWS Ireland (eu-west-1)", async () => {
  type VercelConfig = { regions?: string[]; functions?: Record<string, { regions?: string[] }> };
  const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as VercelConfig;
  assert.deepEqual(cfg.regions, ["dub1"]);
  for (const f of Object.values(cfg.functions || {})) assert.ok(!f.regions || JSON.stringify(f.regions) === '["dub1"]', "no function overrides the region");
  assert.equal(databaseRegion({ TURSO_DATABASE_URL: "libsql://x-y.aws-eu-west-1.turso.io" }), "aws-eu-west-1");
  assert.equal(databaseRegion({ TURSO_DATABASE_URL: "libsql://x-y.turso.io" }), "not in the address");
});
