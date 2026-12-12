// Step 4 tests: Insights data, sample targets, made-up test answers.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-ins-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0005";
delete process.env.TURSO_DATABASE_URL;

const { resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let cookie = "";
const post = (path, body, headers = {}) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie, ...headers } }));
const get = (path) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];

test("setup", async () => {
  const first = await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD });
  cookie = cookieOf(first);
  cookie = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  await post("forms", { definition: sample });
  assert.equal((await post("forms/publish", { id: sample.id, version: 1 })).status, 200);
});

test("Insights data needs a team sign-in", async () => {
  const saved = cookie; cookie = "";
  assert.equal((await get("insights/data?form=" + sample.id)).status, 401);
  assert.equal((await post("forms/sample-answers", { id: sample.id })).status, 401);
  cookie = saved;
});

test("made-up answers are test answers only, and refusals are counted but not sent", async () => {
  const add = await (await post("forms/sample-answers", { id: sample.id, count: 200 })).json();
  assert.equal(add.added, 200);
  const real = await (await get("insights/data?form=" + sample.id)).json();
  assert.equal(real.counts.total, 0, "nothing in real results");
  assert.equal(real.responses.length, 0);
  const t = await (await get("insights/data?form=" + sample.id + "&test=1")).json();
  assert.equal(t.counts.total, 200);
  assert.equal(t.responses.length, 200 - t.counts.refused);
  assert.ok(t.responses.every((r) => r.a.consent === "yes"));
  assert.equal(t.definition.id, sample.id);
  assert.ok(t.responses.every((r) => r.lat == null || Math.round(r.lat * 1000) === r.lat * 1000), "locations stay rounded");
  const cleared = await (await post("forms/sample-answers", { id: sample.id, clear: true })).json();
  assert.equal(cleared.removed, 200);
});

test("sample targets are saved and validated", async () => {
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 0 } })).status, 400);
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 100, by: "gender", groups: { female: -2 } } })).status, 400);
  const ok = await post("insights/targets", { form: sample.id, targets: { total: 732, by: "gender", groups: { female: 366, male: 366 }, calc: { population: 50000, margin: 5, confidence: 95 } } });
  assert.equal(ok.status, 200);
  const d = await (await get("insights/data?form=" + sample.id)).json();
  assert.deepEqual(d.targets.groups, { female: 366, male: 366 });
  assert.equal(d.targets.calc.population, 50000);
});
