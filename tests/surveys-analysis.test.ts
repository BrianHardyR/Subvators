// Step 5 tests: saved models per form, AI themes for written answers, AI explanations of model results.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-ana-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0007";
process.env.ANTHROPIC_API_KEY = "sk-ant-test-not-real";
delete process.env.TURSO_DATABASE_URL;

const { resetForTests } = await import("../api/_lib/db.js");
const ai = await import("../api/_lib/ai.js");
const { POST, GET } = await import("../api/router.js");
after(() => { ai.setFetchForTests(null); resetForTests(); rmSync(dir, { recursive: true, force: true }); });

let reply = {};
const sent = [];
ai.setFetchForTests(async (url, init) => {
  const body = JSON.parse(init.body);
  sent.push(body);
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

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let cookie = "";
const post = (path, body) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie } }));
const get = (path) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const textQ = sample.questions.find((q) => q.type === "text");
const otherQ = sample.questions.find((q) => q.other);

test("setup", async () => {
  cookie = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  cookie = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  await post("forms", { definition: sample });
  await post("forms/publish", { id: sample.id, version: 1 });
  await post("forms/sample-answers", { id: sample.id, count: 120 });
  assert.ok(textQ && otherQ, "the sample has a written question and an Other option");
});

test("models are saved per form, checked, and kept when targets are cleared", async () => {
  const model = { name: "Weekly listeners", outcome: { id: "q1", kind: "binary", yes: ["daily"] }, predictors: [{ id: "gender", kind: "category" }, { id: "age", kind: "category" }] };
  assert.equal((await post("insights/models", { form: sample.id, models: [{ ...model, predictors: [] }] })).status, 400);
  assert.equal((await post("insights/models", { form: sample.id, models: [{ ...model, predictors: [{ id: "q1", kind: "category" }] }] })).status, 400, "outcome can't be a predictor");
  assert.equal((await post("insights/models", { form: sample.id, models: [{ ...model, outcome: { id: "q1", kind: "binary", yes: [] } }] })).status, 400);
  const ok = await post("insights/models", { form: sample.id, models: [model] });
  assert.equal(ok.status, 200);
  await post("insights/targets", { form: sample.id, targets: { total: 100 } });
  await post("insights/targets", { form: sample.id, targets: null });
  const d = await (await get("insights/data?form=" + sample.id + "&test=1")).json();
  assert.equal(d.targets, null);
  assert.deepEqual(d.models, [model]);
});

test("themes: answers are read on the server, grouped, mapped back to interviews, and cached", async () => {
  reply = { themes: [{ name: "News", description: "News in our language", items: [0, 1, 2, 999] }, { name: "Health", description: "Health talks", items: [2, 3] }], note: null };
  const res = await post("ai/themes", { form: sample.id, question: textQ.id, version: 1, test: true });
  assert.equal(res.status, 200, await res.clone().text());
  const r = await res.json();
  assert.equal(r.themes.length, 2);
  assert.equal(r.themes[0].uids.length, 3, "out-of-range numbers are dropped");
  assert.deepEqual(r.themes[1].uids.length, 1, "an answer belongs to one theme only");
  assert.ok(r.themes[0].examples[0].startsWith("Made-up answer"));
  const prompt = JSON.stringify(sent.at(-1).messages);
  assert.ok(prompt.includes("Made-up answer") && !prompt.includes("sample-"), "answer text is sent, interview ids are not");
  const calls = sent.length;
  const again = await (await post("ai/themes", { form: sample.id, question: textQ.id, version: 1, test: true })).json();
  assert.equal(again.cached, true); assert.equal(sent.length, calls, "no second AI call");
  assert.equal((await post("ai/themes", { form: sample.id, question: "gender", version: 1, test: true })).status, 400);
  // Saved: the Insights data brings the grouping back (same version, test answers), and only there.
  const d = await (await get("insights/data?form=" + sample.id + "&test=1&version=1")).json();
  assert.equal(d.themes[textQ.id].themes.length, 2);
  assert.ok(d.themes[textQ.id].savedAt);
  assert.deepEqual((await (await get("insights/data?form=" + sample.id + "&version=1")).json()).themes, {}, "real answers don't show test themes");
  assert.deepEqual((await (await get("insights/data?form=" + sample.id + "&test=1&version=all")).json()).themes, {}, "all versions is its own grouping");
  // Regenerate: asks the AI again even though the answers haven't changed, and replaces the saved one.
  reply = { themes: [{ name: "Music", description: "Music shows", items: [0, 1] }], note: null };
  const fresh = await (await post("ai/themes", { form: sample.id, question: textQ.id, version: 1, test: true, fresh: true })).json();
  assert.equal(fresh.cached, false); assert.equal(sent.length, calls + 1);
  assert.equal((await (await get("insights/data?form=" + sample.id + "&test=1&version=1")).json()).themes[textQ.id].themes[0].name, "Music");
});

test("explain: only the results table is sent", async () => {
  reply = { summary: "Women are more likely to listen daily.", points: ["Gender matters most."], cautions: ["Small sample."] };
  const model = { kind: "logistic", outcome: "Listens daily", respondents: 110, leftOut: 10, fit: "pseudo R2 0.05", rows: [{ question: "Gender", answer: "Male", reference: "Female", estimate: 0.5, low: 0.3, high: 0.8, p: 0.003, count: 50, secret: "x" }] };
  const r = await (await post("ai/explain", { model })).json();
  assert.equal(r.summary, "Women are more likely to listen daily.");
  const prompt = JSON.stringify(sent.at(-1).messages);
  assert.ok(prompt.includes("Listens daily") && !prompt.includes("secret"), "unknown fields are dropped");
  assert.equal((await post("ai/explain", { model: { rows: [] } })).status, 400);
});

test("analysis values: defaults until changed, saved per form, checked, reset, and team-only", async () => {
  const { cleanAnalysis, DEFAULTS } = await import("../api/_routes/insights/analysis.js");
  // Same defaults as the browser's statistics, so a new form starts identical on both sides.
  await import("../insights/stats.js");
  assert.deepEqual(globalThis.SVStats.defaults(), DEFAULTS);

  const url = "insights/data?form=" + sample.id + "&version=1&test=1";
  assert.equal((await (await get(url)).json()).analysis, null, "a new form uses the defaults");

  const mine = { stars: [0.1, 0.05, 0.01], v: [0.1, 0.2, 0.3], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 30 };
  const saved = await post("insights/analysis", { form: sample.id, analysis: mine });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.deepEqual((await (await get(url)).json()).analysis, mine);
  // Saving values keeps the saved models (same settings row).
  assert.ok(Array.isArray((await (await get(url)).json()).models));

  // A partial change fills the rest from the defaults.
  assert.deepEqual(cleanAnalysis({ v: [0.2, 0.4, 0.6] }), { ...DEFAULTS, v: [0.2, 0.4, 0.6] });
  for (const [bad, msg] of [
    [{ stars: [0.01, 0.05, 0.001] }, /smaller than the one before/],
    [{ stars: [0.5, 0.01, 0.001] }, /between 0 and 0.2/],
    [{ v: [0.3, 0.2, 0.5] }, /must rise/],
    [{ rho: [0.1, 0.3, 1.2] }, /must rise/],
    [{ eps: [0.01, "x", 0.14] }, /use numbers/],
    [{ eps: [0.01, 0.06] }, /three values/],
    [{ minN: 5 }, /10 to 1000/],
    [{ minN: 20.5 }, /whole number/],
  ]) {
    const r = await post("insights/analysis", { form: sample.id, analysis: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match((await r.json()).error, msg);
  }
  assert.deepEqual((await (await get(url)).json()).analysis, mine, "a refused change leaves the saved values alone");

  assert.equal((await post("insights/analysis", { form: sample.id, analysis: null })).status, 200);
  assert.equal((await (await get(url)).json()).analysis, null, "reset goes back to the defaults");
  assert.equal((await post("insights/analysis", { form: "no-such-form", analysis: null })).status, 404);

  const saveCookie = cookie; cookie = "";
  assert.equal((await post("insights/analysis", { form: sample.id, analysis: mine })).status, 401);
  cookie = saveCookie;
});

test("changed values change the labels, stars and readings in the browser statistics", async () => {
  const S = globalThis.SVStats;
  S.configure({ stars: [0.1, 0.05, 0.01], v: [0.1, 0.2, 0.3] });
  assert.equal(S.alpha(), 0.1);
  assert.equal(S.stars(0.07), "*");
  assert.equal(S.gloss(0.03), "unlikely to be chance");
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.25, k: 1 }), "moderate");
  assert.equal(S.effectLabel({ test: "Spearman", effect: 0.25 }), "weak", "untouched measures keep their defaults");
  S.configure(null);
  assert.equal(S.stars(0.07), "");
  assert.equal(S.effectLabel({ test: "chi-square", effect: 0.25, k: 1 }), "weak");
});
