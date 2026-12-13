// Live updates: every write bumps a counter for its area, and /api/changes reports them, so open pages
// refetch only what changed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-live-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0015";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let admin = "", ip = 1;
const post = (path, body, cookie = admin) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `198.18.0.${ip++}`, cookie } }));
const get = (path, cookie = admin) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const changes = async () => (await (await get("changes")).json()).changes;

test("setup", async () => {
  admin = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }, ""));
  admin = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  assert.ok((await post("forms", { definition: { ...sample, id: "live-a", mode: "self" } })).ok);
  assert.equal((await post("forms/publish", { id: "live-a", version: 1 })).status, 200);
});

test("only the team can ask, and it isn't cached", async () => {
  assert.equal((await get("changes", "")).status, 401);
  assert.equal((await get("changes")).headers.get("cache-control"), "private, no-store");
});

test("each kind of write moves its own area's number, and only that one", async () => {
  const before = await changes();
  assert.ok(before.forms >= 2, "saving and publishing the form counted");
  await post("public/submit", { form: "live-a", responses: [{ uid: "live-answer-1", version: 1, answers: { consent: "yes" } }] }, "");
  let now = await changes();
  assert.equal(now["responses:live-a"], (before["responses:live-a"] || 0) + 1);
  assert.equal(now.forms, before.forms, "answers don't touch the forms area");

  await post("forms/links", { form: "live-a", name: "Radio" });
  await post("public/open", { form: "live-a", link: null }, "");
  const after1 = await changes();
  assert.ok(after1["links:live-a"] >= 1);
  assert.ok(after1.forms > now.forms, "a main-link open updates the form's count");

  now = after1;
  await post("enumerators", { name: "Amina" });
  assert.equal((await changes()).enumerators, (now.enumerators || 0) + 1);

  await post("team/privacy", { privacy: { controller: "A", contact: "b" } });
  assert.ok((await changes()).settings >= 1);

  const c = await db();
  const v = (await changes())["responses:live-a"];
  await c.execute("DELETE FROM responses WHERE uid = 'live-answer-1'");
  assert.equal((await changes())["responses:live-a"], v + 1, "deletions count too");
});
