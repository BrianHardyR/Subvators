// Studio Home: recent campaigns, surveys in progress, and what needs attention.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-home-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0006";
delete process.env.TURSO_DATABASE_URL;

const { resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let cookie = "";
const post = (path, body) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie } }));
const get = (path) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const home = async () => (await get("home?tz=-180")).json();

test("Home needs a team sign-in", async () => {
  assert.equal((await get("home")).status, 401);
});

test("a saved draft is a recent campaign that needs publishing", async () => {
  cookie = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  cookie = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  await post("forms", { definition: sample });
  const h = await home();
  assert.equal(h.recent[0].id, sample.id);
  assert.equal(h.inProgress.length, 0);
  assert.ok(h.attention.some((a) => a.kind === "publish" && a.form === sample.id));
});

test("a live form is in progress, with today's count and a nudge when it has no answers", async () => {
  assert.equal((await post("forms/publish", { id: sample.id, version: 1 })).status, 200);
  let h = await home();
  assert.equal(h.inProgress.length, 1);
  assert.deepEqual(h.inProgress[0].week, [0, 0, 0, 0, 0, 0, 0]);
  assert.ok(h.attention.some((a) => a.kind === "empty"));
  assert.ok(!h.attention.some((a) => a.kind === "publish"));

  // Made-up test answers never count as real progress.
  await post("forms/sample-answers", { id: sample.id, count: 20 });
  h = await home();
  assert.equal(h.inProgress[0].responses, 0);

  // A target shows on the card; reaching it is flagged.
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 1 } })).status, 200);
  h = await home();
  assert.equal(h.inProgress[0].target, 1);
});

test("forms list carries an updated time for ordering recents", async () => {
  const f = await (await get("forms")).json();
  assert.ok(f.forms[0].updated && !Number.isNaN(Date.parse(f.forms[0].updated)));
});
