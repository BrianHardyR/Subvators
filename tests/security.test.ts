// Security checks: password hashing and upgrades, separate signatures for sessions and phone tokens,
// signing out everywhere, temporary password expiry, sign-in limits, cross-site requests and answer keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_PASSWORD as ADMIN_PW, cookieOf, errorOf, get, post, reply, useTestDatabase } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import * as auth from "../api/_lib/auth.js";
import { cleanAnswers } from "../api/_lib/forms.js";
import { clientKey, pruneRateRows, rateAddress } from "../api/_lib/http.js";
import type { FormDefinition } from "../shared/form.js";
import type { MemberAdded } from "../shared/api/team-members.js";

const BREAKGLASS = "vercel-breakglass-value-0008";
useTestDatabase("sec", { BREAKGLASS_PASSWORD: BREAKGLASS });

const base = "https://subvators.test";
// Rate limits here depend on the address, so each call says which one it comes from.
const req = (path: string, body: unknown, { cookie = "", ip = "10.0.0.1", headers = {} }: { cookie?: string; ip?: string; headers?: Record<string, string> } = {}): Promise<Response> =>
  post(path, body, cookie, { "x-forwarded-for": ip, ...headers });
const me = (cookie: string): Promise<Response> => get("auth/me", cookie);
const hashOf = async (email: string): Promise<string> => (await one<{ hash: string }>(await db(), "SELECT hash FROM team_users WHERE email = ?", [email]))?.hash ?? "";
let admin = "";

test("passwords use scrypt N=2^17; old hashes still work and are upgraded at sign-in", async () => {
  const h = await auth.hashPassword("correct horse battery");
  assert.match(h, /^scrypt2\$17\$/);
  assert.equal(await auth.checkPassword("correct horse battery", h), true);
  assert.equal(await auth.checkPassword("wrong horse battery", h), false);
  assert.equal(await auth.checkPassword("x", "scrypt2$99$a$b"), false); // unknown cost refused

  admin = cookieOf(await req("auth/login", { email: "breakglass", password: BREAKGLASS }));
  admin = cookieOf(await req("auth/password", { current: BREAKGLASS, next: ADMIN_PW }, { cookie: admin }));
  const c = await db();
  await c.execute({ sql: "UPDATE team_users SET hash = ? WHERE email = 'breakglass'", args: [await auth.hashCode(ADMIN_PW)] });
  assert.match(await hashOf("breakglass"), /^scrypt\$/);
  const res = await req("auth/login", { email: "breakglass", password: ADMIN_PW });
  assert.equal(res.status, 200);
  admin = cookieOf(res);
  assert.match(await hashOf("breakglass"), /^scrypt2\$17\$/);
});

test("password rules: length limits and the most common passwords", () => {
  assert.match(auth.passwordProblem("short") ?? "", /at least/);
  assert.match(auth.passwordProblem("x".repeat(300)) ?? "", /at most/);
  assert.match(auth.passwordProblem("Password1234!") ?? "", /easy to guess/);
  assert.match(auth.passwordProblem("aaaaaaaaaaaaaa") ?? "", /easy to guess/);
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
  const added = await reply<MemberAdded>(await req("team", { email: "amina@example.org", name: "Amina" }, { cookie: admin }));
  assert.equal((await req("auth/login", { email: "amina@example.org", password: added.temporaryPassword }, { ip: "10.0.0.2" })).status, 200);
  const c = await db();
  await c.execute("UPDATE team_users SET updated_at = '2020-01-01T00:00:00.000Z' WHERE email = 'amina@example.org'");
  // Changing their role or switching them off and on again doesn't give the old temporary password more time.
  for (const action of ["make-admin", "make-member", "disable", "enable"]) {
    assert.equal((await req("team/update", { email: "amina@example.org", action }, { cookie: admin })).status, 200);
  }
  const res = await req("auth/login", { email: "amina@example.org", password: added.temporaryPassword }, { ip: "10.0.0.2" });
  assert.equal(res.status, 401);
  assert.match(await errorOf(res), /expired/);
});

test("guessing one account from many addresses is limited", async () => {
  let last: Response | undefined;
  for (let i = 0; i < 21; i++) last = await req("auth/login", { email: "amina@example.org", password: "wrong guess " + i }, { ip: "172.16.0." + i });
  assert.equal(last?.status, 429);
});

test("wrong guesses from many addresses can't lock someone out: the right password still signs in", async () => {
  for (let i = 0; i < 21; i++) await req("auth/login", { email: "breakglass", password: "wrong guess " + i }, { ip: "172.17.0." + i });
  // Past the account's limit a wrong password is answered "too many attempts", from any address...
  assert.equal((await req("auth/login", { email: "breakglass", password: "one more wrong guess" }, { ip: "172.18.0.1" })).status, 429);
  // ...but the account's own password still works.
  const res = await req("auth/login", { email: "breakglass", password: ADMIN_PW }, { ip: "172.18.0.2" });
  assert.equal(res.status, 200);
  admin = cookieOf(res);
  // One address (or one address and account) guessing again and again is still stopped before the password is checked.
  for (let i = 0; i < 8; i++) await req("auth/login", { email: "breakglass", password: "pair guess " + i }, { ip: "172.19.0.1" });
  assert.equal((await req("auth/login", { email: "breakglass", password: ADMIN_PW }, { ip: "172.19.0.1" })).status, 429);
});

test("a failed sign-in with an unknown email logs a keyed hash, never the email typed", async () => {
  await req("auth/login", { email: "Someone.Private@example.org", password: "not a password at all" }, { ip: "10.9.0.1" });
  await req("auth/login", { email: "breakglass", password: "not a password at all" }, { ip: "10.9.0.2" });
  const c = await db();
  const logged = (await c.execute("SELECT detail FROM app_log WHERE message = 'failed sign-in'")).rows.map((r) => String(r["detail"]));
  assert.ok(!logged.some((d) => d.toLowerCase().includes("someone.private")), "the unknown email is not logged");
  assert.ok(logged.some((d) => /"unknownAccount":"[0-9a-f]{24}"/.test(d)));
  assert.ok(logged.some((d) => d.includes('"email":"breakglass"')), "a real account is still named");
  const keys = (await c.execute("SELECT key FROM login_attempts")).rows.map((r) => String(r["key"]));
  assert.ok(!keys.some((k) => k.includes("someone.private") || k.includes("breakglass")), "nor kept in the sign-in limits");
});

test("wrong guesses of the current password are limited", async () => {
  let last: Response | undefined;
  for (let i = 0; i < 9; i++) last = await req("auth/password", { current: "not it " + i, next: "another long passphrase" }, { cookie: admin });
  assert.equal(last?.status, 429);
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
  const def: FormDefinition = { id: "keys", mode: "self", languages: ["en"], title: { en: "Keys" },
    questions: [{ id: "constructor", type: "text", text: { en: "A" } }, { id: "tostring", type: "text", text: { en: "B" } }] };
  assert.deepEqual(cleanAnswers(def, {}).clean, {});
  assert.deepEqual(cleanAnswers(def, { constructor: "hello" }).clean, { constructor: "hello" });
});

test("IP addresses are never stored: rate limits use a keyed hash, and old rows are pruned", async () => {
  const req = (ip: string): Request => new Request("https://x.test/", { headers: { "x-forwarded-for": ip + ", 10.0.0.1" } });
  const a = clientKey(req("203.0.113.7")), b = clientKey(req("203.0.113.8"));
  assert.match(a, /^h[0-9a-f]{24}$/);
  assert.ok(!a.includes("203.0.113"), "no address in the key");
  assert.equal(a, clientKey(req("203.0.113.7")), "the same address matches again");
  assert.notEqual(a, b);
  assert.equal(clientKey(new Request("https://x.test/")), "unknown");
  assert.equal(typeof pruneRateRows, "function");
});

test("IPv6 addresses count by their /64 network; IPv4 addresses whole", () => {
  const key = (ip: string): string => clientKey(new Request("https://x.test/", { headers: { "x-forwarded-for": ip } }));
  assert.equal(key("2001:db8:1:2::1"), key("2001:db8:1:2:ffff:eeee:dddd:cccc"), "the same /64");
  assert.equal(key("2001:DB8:1:2::1"), key("2001:0db8:0001:0002:0:0:0:9"), "however it is written");
  assert.notEqual(key("2001:db8:1:2::1"), key("2001:db8:1:3::1"), "another /64");
  assert.equal(rateAddress("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(rateAddress("::1"), "0:0:0:0::/64");
  assert.equal(rateAddress("fe80::1%eth0"), "fe80:0:0:0::/64");
  assert.equal(rateAddress("203.0.113.7"), "203.0.113.7");
  assert.equal(rateAddress("::ffff:203.0.113.7"), "203.0.113.7", "an IPv4 address written as IPv6 counts as itself");
  assert.notEqual(key("203.0.113.7"), key("203.0.113.8"));
});

test("rate-limit rows go after a day and log records after 180 days", async () => {
  const c = await db();
  const old = new Date(Date.now() - 2 * 864e5).toISOString(), ancient = new Date(Date.now() - 200 * 864e5).toISOString(), recentLog = new Date(Date.now() - 10 * 864e5).toISOString();
  await c.batch([
    { sql: "INSERT INTO rate_events (key, at) VALUES ('prune-old', ?)", args: [old] },
    { sql: "INSERT INTO rate_events (key) VALUES ('prune-new')", args: [] },
    { sql: "INSERT INTO login_attempts (key, at) VALUES ('prune-old', ?)", args: [old] },
    { sql: "INSERT INTO app_log (level, message, at) VALUES ('info', 'prune-ancient', ?)", args: [ancient] },
    { sql: "INSERT INTO app_log (level, message, at) VALUES ('info', 'prune-recent', ?)", args: [recentLog] },
  ], "write");
  const rnd = Math.random; Math.random = () => 0;
  try { await pruneRateRows(c); } finally { Math.random = rnd; }
  const n = async (sql: string): Promise<number> => Number((await one<{ n: number }>(c, sql))?.n);
  assert.equal(await n("SELECT COUNT(*) AS n FROM rate_events WHERE key = 'prune-old'"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM rate_events WHERE key = 'prune-new'"), 1);
  assert.equal(await n("SELECT COUNT(*) AS n FROM login_attempts WHERE key = 'prune-old'"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM app_log WHERE message = 'prune-ancient'"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM app_log WHERE message = 'prune-recent'"), 1);
});
