// Ratings with their own range (e.g. 1 to 5), end to end: AI drafting, saving and publishing,
// made-up test answers, answers sent from phones, a later version with another range, and Insights data.
// Older forms with no range must keep working as 0 to 10.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-rate-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0011";
process.env.ANTHROPIC_API_KEY = "sk-ant-test-not-real";
delete process.env.TURSO_DATABASE_URL;

const { resetForTests } = await import("../api/_lib/db.js");
const ai = await import("../api/_lib/ai.js");
const { checkDefinition } = await import("../api/_lib/forms.js");
const { makeAnswers } = await import("../api/_lib/sample-answers.js");
const { POST, GET } = await import("../api/router.js");
after(() => { ai.setFetchForTests(null); resetForTests(); rmSync(dir, { recursive: true, force: true }); });

let reply = {};
ai.setFetchForTests(async (url, init) => {
  const body = JSON.parse(init.body);
  const events = [
    ["message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: JSON.stringify(reply) } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
});

const base = "https://subvators.test";
let cookie = "", ip = 1;
const post = (path, body, headers = {}) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++}`, cookie, ...headers } }));
const get = (path) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const q = (o) => ({ note: null, required: true, role: null, options: [], other: false, showIf: null, endIf: [], min: null, max: null, ...o });

test("setup: sign in", async () => {
  cookie = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  cookie = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  assert.ok(cookie);
});

let def;
test("AI drafting keeps a rating's range, and leaves older-style ratings as 0 to 10", async () => {
  reply = {
    title: "Signal survey", intro: null, notes: [],
    questions: [
      q({ id: "gender", type: "one", text: "Gender", role: "gender", options: [{ id: "female", label: "Female" }, { id: "male", label: "Male" }] }),
      q({ id: "signal", type: "score", text: "Rate the signal", min: 1, max: 5 }),
      q({ id: "recommend", type: "score", text: "How likely are you to recommend the station?" }),
      q({ id: "why", type: "text", text: "Why?", required: false }),
    ],
  };
  const res = await post("ai/draft", { id: "signal-survey", mode: "self", brief: "Signal quality, rated 1 to 5." });
  assert.equal(res.status, 200, await res.clone().text());
  def = (await res.json()).definition;
  const signal = def.questions.find((x) => x.id === "signal"), rec = def.questions.find((x) => x.id === "recommend");
  assert.deepEqual([signal.min, signal.max], [1, 5]);
  assert.ok(!("min" in rec) && !("max" in rec), "no range means 0 to 10");
  assert.deepEqual(checkDefinition(def).errors, []);
});

test("saving and publishing a form with a 1 to 5 rating and words at its ends", async () => {
  def.questions.find((x) => x.id === "signal").lowLabel = { en: "Very weak" };
  def.questions.find((x) => x.id === "signal").highLabel = { en: "Very strong" };
  const saved = await post("forms", { definition: def });
  assert.ok([200, 201].includes(saved.status), await saved.clone().text());
  assert.equal((await post("forms/publish", { id: def.id, version: 1, override: true })).status, 200);
  const pub = await (await get("public/form?id=" + def.id)).json();
  const s = (pub.form || pub).questions.find((x) => x.id === "signal");
  assert.deepEqual([s.min, s.max, s.lowLabel.en, s.highLabel.en], [1, 5, "Very weak", "Very strong"], "phones get the range and words");
});

test("made-up test answers stay inside each rating's range", async () => {
  const list = makeAnswers(def, 400);
  const sig = list.map((r) => r.answers.signal).filter((v) => v != null), rec = list.map((r) => r.answers.recommend).filter((v) => v != null);
  assert.ok(sig.length > 300 && rec.length > 300);
  assert.ok(sig.every((v) => Number.isInteger(v) && v >= 1 && v <= 5), "1 to 5");
  assert.ok(rec.every((v) => Number.isInteger(v) && v >= 0 && v <= 10), "0 to 10");
  assert.ok(new Set(sig).size >= 4 && new Set(rec).size >= 6, "spread across the range");
  const r = await post("forms/sample-answers", { id: def.id, count: 80 });
  assert.equal(r.status, 200);
});

const one = (n, answers, version = 1) => ({ uid: "rate-uid-" + String(n).padStart(6, "0"), version, lang: "en", started: new Date().toISOString(), finished: new Date().toISOString(), complete: true, answers });
test("phones: answers inside the range are kept, outside it are refused", async () => {
  const send = (list) => POST(new Request(`${base}/api/public/submit`, { method: "POST", body: JSON.stringify({ form: def.id, responses: list }), headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.10" } }));
  const r = await (await send([
    one(1, { gender: "female", signal: 1, recommend: 0 }),
    one(2, { gender: "male", signal: 5, recommend: 10 }),
    one(3, { gender: "female", signal: 0, recommend: 5 }),
    one(4, { gender: "male", signal: 6, recommend: 5 }),
    one(5, { gender: "male", signal: 3, recommend: 11 }),
    one(6, { gender: "male", signal: "4", recommend: 7 }),
  ])).json();
  assert.deepEqual(r.accepted.sort(), ["rate-uid-000001", "rate-uid-000002", "rate-uid-000006"]);
  assert.equal(r.rejected.length, 3);
  assert.ok(r.rejected.find((x) => x.uid === "rate-uid-000003").reason.includes("1 to 5"));
});

test("a later version with another range: each answer is checked against its own version", async () => {
  const v2 = structuredClone(def);
  Object.assign(v2.questions.find((x) => x.id === "signal"), { min: 0, max: 10 });
  delete v2.questions.find((x) => x.id === "signal").lowLabel;
  assert.ok([200, 201].includes((await post("forms", { definition: v2 })).status));
  assert.equal((await post("forms/publish", { id: def.id, version: 2, override: true })).status, 200);
  const send = (list) => POST(new Request(`${base}/api/public/submit`, { method: "POST", body: JSON.stringify({ form: def.id, responses: list }), headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.11" } }));
  const r = await (await send([one(10, { gender: "female", signal: 9, recommend: 9 }, 2), one(11, { gender: "female", signal: 9, recommend: 9 }, 1), one(12, { gender: "male", signal: 4, recommend: 2 }, 1)])).json();
  assert.deepEqual(r.accepted.sort(), ["rate-uid-000010", "rate-uid-000012"], "9 fits version 2's 0 to 10, not version 1's 1 to 5");
});

test("Insights data: real answers carry their numbers, test answers stay apart, both versions together", async () => {
  const real = await (await get("insights/data?form=" + def.id + "&version=all")).json();
  const vals = real.responses.map((r) => [r.v, r.a.signal]);
  assert.deepEqual(vals.sort(), [[1, 1], [1, 4], [1, 4], [1, 5], [2, 9]].sort((a, b) => String(a).localeCompare(String(b))).sort());
  assert.ok(real.definition.questions.find((x) => x.id === "signal").max === 10, "all versions use the newest wording");
  const v1 = await (await get("insights/data?form=" + def.id + "&version=1")).json();
  assert.deepEqual(v1.definition.questions.find((x) => x.id === "signal").max, 5);
  const test1 = await (await get("insights/data?form=" + def.id + "&version=1&test=1")).json();
  assert.equal(test1.responses.length, 80, "made-up answers only under test");
  assert.ok(test1.responses.every((r) => r.a.signal == null || (r.a.signal >= 1 && r.a.signal <= 5)));
});

test("models can predict a rating or use it as a predictor", async () => {
  const models = [
    { name: "Signal by gender", outcome: { id: "signal", kind: "number" }, predictors: [{ id: "gender", kind: "category" }] },
    { name: "Recommend by signal", outcome: { id: "recommend", kind: "number" }, predictors: [{ id: "signal", kind: "number" }] },
  ];
  const r = await post("insights/models", { form: def.id, models });
  assert.equal(r.status, 200, await r.clone().text());
  const d = await (await get("insights/data?form=" + def.id + "&test=1")).json();
  assert.equal(d.models.length, 2);
});
