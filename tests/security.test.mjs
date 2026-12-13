// Security checks: password hashing and upgrades, separate signatures for sessions and phone tokens,
// signing out everywhere, temporary password expiry, sign-in limits, cross-site requests and answer keys.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-sec-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0008";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
const auth = await import("../api/_lib/auth.js");
const { cleanAnswers } = await import("../api/_lib/forms.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const base = "https://subvators.test";
const req = (path, body, { cookie = "", ip = "10.0.0.1", headers = {} } = {}) => POST(new Request(`${base}/api/${path}`, {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie, "x-forwarded-for": ip, ...headers },
}));
const me = (cookie) => GET(new Request(`${base}/api/auth/me`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const ADMIN_PW = "a long new admin passphrase";
let admin = "";

test("passwords use scrypt N=2^17; old hashes still work and are upgraded at sign-in", async () => {
  const h = await auth.hashPassword("correct horse battery");
  assert.match(h, /^scrypt2\$17\$/);
  assert.equal(await auth.checkPassword("correct horse battery", h), true);
  assert.equal(await auth.checkPassword("wrong horse battery", h), false);
  assert.equal(await auth.checkPassword("x", "scrypt2$99$a$b"), false); // unknown cost refused

  admin = cookieOf(await req("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  admin = cookieOf(await req("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: ADMIN_PW }, { cookie: admin }));
  const c = await db();
  await c.execute({ sql: "UPDATE team_users SET hash = ? WHERE email = 'breakglass'", args: [await auth.hashCode(ADMIN_PW)] });
  assert.match((await c.execute("SELECT hash FROM team_users WHERE email = 'breakglass'")).rows[0].hash, /^scrypt\$/);
  const res = await req("auth/login", { email: "breakglass", password: ADMIN_PW });
  assert.equal(res.status, 200);
  admin = cookieOf(res);
  assert.match((await c.execute("SELECT hash FROM team_users WHERE email = 'breakglass'")).rows[0].hash, /^scrypt2\$17\$/);
});

test("password rules: length limits and the most common passwords", () => {
  assert.match(auth.passwordProblem("short"), /at least/);
  assert.match(auth.passwordProblem("x".repeat(300)), /at most/);
  assert.match(auth.passwordProblem("Password1234!"), /easy to guess/);
  assert.match(auth.passwordProblem("aaaaaaaaaaaaaa"), /easy to guess/);
  assert.equal(auth.passwordProblem("the radio plays at dawn"), null);
});

test("a phone token is not a session, and a session is not a phone token", async () => {
  const token = auth.signToken({ kind: "enumerator", e: "x", f: "y", email: "breakglass" });
  assert.equal((await me("sv_session=" + token)).status, 401);
  const sessionValue = admin.split("=")[1];
  assert.equal(auth.readToken(new Request(base, { headers: { authorization: "Bearer " + sessionValue } })), null);
  assert.ok(auth.readToken(new Request(base, { headers: { authorization: "Bearer " + token } })));
});

test("signing out ends the session everywhere, not only in this browser", async () => {
  const other = cookieOf(await req("auth/login", { email: "breakglass", password: ADMIN_PW }));
  assert.equal((await me(other)).status, 200);
  await req("auth/logout", {}, { cookie: admin });
  assert.equal((await me(admin)).status, 401);
  assert.equal((await me(other)).status, 401);
  admin = cookieOf(await req("auth/login", { email: "breakglass", password: ADMIN_PW }));
});

test("temporary passwords from an admin expire after 7 days", async () => {
  const added = await (await req("team", { email: "amina@example.org", name: "Amina" }, { cookie: admin })).json();
  assert.equal((await req("auth/login", { email: "amina@example.org", password: added.temporaryPassword }, { ip: "10.0.0.2" })).status, 200);
  const c = await db();
  await c.execute("UPDATE team_users SET updated_at = '2020-01-01T00:00:00.000Z' WHERE email = 'amina@example.org'");
  const res = await req("auth/login", { email: "amina@example.org", password: added.temporaryPassword }, { ip: "10.0.0.2" });
  assert.equal(res.status, 401);
  assert.match((await res.json()).error, /expired/);
});

test("guessing one account from many addresses is limited", async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await req("auth/login", { email: "amina@example.org", password: "wrong guess " + i }, { ip: "172.16.0." + i });
  assert.equal(last.status, 429);
});

test("wrong guesses of the current password are limited", async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await req("auth/password", { current: "not it " + i, next: "another long passphrase" }, { cookie: admin });
  assert.equal(last.status, 429);
});

test("changes sent from another site's page are refused", async () => {
  const evil = await req("team", { email: "x@example.org", name: "X" }, { cookie: admin, headers: { origin: "https://evil.example" } });
  assert.equal(evil.status, 403);
  const fetchMeta = await req("team", { email: "x@example.org", name: "X" }, { cookie: admin, headers: { "sec-fetch-site": "cross-site" } });
  assert.equal(fetchMeta.status, 403);
  const own = await req("auth/login", { email: "nobody@example.org", password: "whatever it is" }, { headers: { origin: base, "sec-fetch-site": "same-origin" } });
  assert.equal(own.status, 401); // reached the handler
});

test("answers only count keys that were actually sent", () => {
  const def = { questions: [{ id: "constructor", type: "text" }, { id: "tostring", type: "text" }] };
  assert.deepEqual(cleanAnswers(def, {}).clean, {});
  assert.deepEqual(cleanAnswers(def, { constructor: "hello" }).clean, { constructor: "hello" });
});
