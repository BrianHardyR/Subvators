// Privacy notice and retention: set by admins in Studio, shown on every form, and answers past the
// retention period deleted (with their search entries and AI themes) only after an explicit confirm.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-priv-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0012";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
const { applyRetention, cleanPrivacy } = await import("../api/_lib/privacy.js");
await import("../s/privacy-notice.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let admin = "", member = "", ip = 1;
const post = (path, body, cookie = admin) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++}`, cookie } }));
const get = (path, cookie = admin) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const months = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString(); };

test("setup: an admin, a member and a live form with answers", async () => {
  admin = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }, ""));
  admin = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  const temp = (await (await post("team", { name: "Field Lead", email: "lead@example.org" })).json()).temporaryPassword;
  member = cookieOf(await post("auth/login", { email: "lead@example.org", password: temp }, ""));
  member = cookieOf(await post("auth/password", { current: temp, next: "green hills of yumbe" }, member));
  assert.ok(admin && member);
  await post("forms", { definition: sample });
  assert.equal((await post("forms/publish", { id: sample.id, version: 1 })).status, 200);
});

test("until it is set up, forms show no notice and nothing is deleted", async () => {
  const pub = await (await get("public/form?id=" + sample.id, "")).json();
  assert.equal(pub.privacy, null);
  const d = await (await get("team/privacy", member)).json();
  assert.equal(d.privacy.controller, "");
  assert.equal(d.privacy.retentionMonths, null);
  assert.ok(d.choices.includes(24));
});

test("the settings are checked, and only admins can change them", () => {
  assert.throws(() => cleanPrivacy({ controller: "Subvators Hub" }), /Add a contact/);
  assert.throws(() => cleanPrivacy({ contact: "privacy@example.org" }), /who is responsible/);
  assert.throws(() => cleanPrivacy({ controller: "A", contact: "b", retentionMonths: 0 }), /1 to 120/);
  assert.throws(() => cleanPrivacy({ controller: "A", contact: "b", retentionMonths: 6.5 }), /whole number/);
  assert.throws(() => cleanPrivacy({ controller: "x".repeat(121), contact: "b" }), /120 characters/);
  assert.deepEqual(cleanPrivacy({ controller: "  Subvators   Hub ", contact: "privacy@example.org", retentionMonths: "24" }), { controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: 24, notice: "" });
});

test("members can't save; admins can, and every form then shows the notice", async () => {
  const p = { controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: null, notice: "Interviews are voluntary." };
  assert.equal((await post("team/privacy", { privacy: p }, member)).status, 403);
  assert.equal((await post("team/privacy", { privacy: p }, "")).status, 401);
  const r = await post("team/privacy", { privacy: p });
  assert.equal(r.status, 200, await r.clone().text());
  const pub = await (await get("public/form?id=" + sample.id, "")).json();
  assert.deepEqual(pub.privacy, { controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: null, notice: "Interviews are voluntary." });
});

test("the notice text says who, why, how long, how to ask, and follows the language", () => {
  const n = globalThis.SVPrivacyNotice({ controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: 24, notice: "Extra." }, "en");
  assert.equal(n.summary, "Privacy: your answers are collected by Subvators Hub.");
  assert.match(n.paragraphs[0], /Subvators Hub is responsible .* \(the data controller\)/);
  assert.match(n.paragraphs[1], /Ireland\).* kept for 2 years and then deleted/);
  assert.match(n.paragraphs[2], /see, correct or delete .* privacy@example.org/);
  assert.equal(n.paragraphs[3], "Extra.");
  assert.match(globalThis.SVPrivacyNotice({ controller: "A", contact: "b", retentionMonths: 18 }, "en").paragraphs[1], /18 months/);
  assert.match(globalThis.SVPrivacyNotice({ controller: "A", contact: "b", retentionMonths: null }, "en").paragraphs[1], /until the survey team deletes them/);
  const sw = globalThis.SVPrivacyNotice({ controller: "A", contact: "b", retentionMonths: 36 }, "sw");
  assert.match(sw.summary, /^Faragha/);
  assert.match(sw.paragraphs[1], /miaka 3/);
  assert.equal(globalThis.SVPrivacyNotice({ controller: "A", contact: "b" }, "ar").summary, "Privacy: your answers are collected by A.", "other languages use English");
  assert.equal(globalThis.SVPrivacyNotice({ controller: "", contact: "" }, "en"), null);
});

test("a retention period that would delete answers needs the exact count confirmed, then deletes them and what came from them", async () => {
  const c = await db();
  const ins = (uid, at, test = 0) => ({ sql: "INSERT INTO responses (uid, form_id, version, answers, is_test, complete, consent, received_at) VALUES (?, ?, 1, '{}', ?, 1, 1, ?)", args: [uid, sample.id, test, at] });
  await c.batch([ins("old-1", months(30)), ins("old-2", months(25)), ins("old-test", months(26), 1), ins("new-1", months(2))], "write");
  await c.batch([
    { sql: "INSERT INTO search_index (id, kind, form_id, text, body, hash, emb) VALUES ('a:old-1:q1', 'answer', ?, 't', 't', 'h', vector32('[0]'))", args: [sample.id] },
    { sql: "INSERT INTO search_index (id, kind, form_id, text, body, hash, emb) VALUES ('a:new-1:q1', 'answer', ?, 't', 't', 'h', vector32('[0]'))", args: [sample.id] },
    { sql: "INSERT INTO ai_cache (key, kind, result, form_id) VALUES ('themes-saved|x', 'themes-saved', '{}', ?)", args: [sample.id] },
  ], "write");
  const preview = await (await get("team/privacy?months=24")).json();
  assert.equal(preview.wouldDelete, 3);

  const p = { controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: 24, notice: "" };
  const refused = await post("team/privacy", { privacy: p });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).wouldDelete, 3);
  assert.equal((await post("team/privacy", { privacy: p, confirmDelete: 2 })).status, 409, "a stale count is refused");
  const n = async (sql) => Number((await c.execute(sql)).rows[0].n);
  assert.equal(await n("SELECT COUNT(*) AS n FROM responses WHERE uid LIKE 'old-%'"), 3, "nothing deleted before the confirm");

  const ok = await post("team/privacy", { privacy: p, confirmDelete: 3 });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).deleted, 3);
  assert.equal(await n("SELECT COUNT(*) AS n FROM responses WHERE uid LIKE 'old-%'"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM responses WHERE uid = 'new-1'"), 1);
  assert.equal(await n("SELECT COUNT(*) AS n FROM search_index WHERE id = 'a:old-1:q1'"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM search_index WHERE id = 'a:new-1:q1'"), 1);
  assert.equal(await n("SELECT COUNT(*) AS n FROM ai_cache WHERE form_id = '" + sample.id + "' AND kind LIKE 'themes%'"), 0);
  const pub = await (await get("public/form?id=" + sample.id, "")).json();
  assert.equal(pub.privacy.retentionMonths, 24);
});

test("after that, answers passing the age are deleted at most once a day, from team pages", async () => {
  const c = await db();
  await c.execute({ sql: "INSERT INTO responses (uid, form_id, version, answers, received_at) VALUES ('aged-1', ?, 1, '{}', ?)", args: [sample.id, months(25)] });
  assert.equal((await applyRetention(c)).skipped, "ran today", "already ran when the settings were saved");
  const tomorrow = new Date(Date.now() + 864e5);
  assert.equal((await applyRetention(c, { now: tomorrow })).deleted, 1);
  assert.equal(Number((await c.execute("SELECT COUNT(*) AS n FROM responses WHERE uid = 'aged-1'")).rows[0].n), 0);
  const d = await (await get("team/privacy")).json();
  assert.equal(d.lastRun.deleted, 1);
  // Home still works and runs the check without error.
  assert.equal((await get("home")).status, 200);
});

test("going back to 'until the team deletes them' stops deletion", async () => {
  const c = await db();
  await post("team/privacy", { privacy: { controller: "Subvators Hub", contact: "privacy@example.org", retentionMonths: null } });
  await c.execute({ sql: "INSERT INTO responses (uid, form_id, version, answers, received_at) VALUES ('kept-1', ?, 1, '{}', ?)", args: [sample.id, months(200)] });
  assert.equal((await applyRetention(c, { force: true })).deleted, 0);
  assert.equal(Number((await c.execute("SELECT COUNT(*) AS n FROM responses WHERE uid = 'kept-1'")).rows[0].n), 1);
});
