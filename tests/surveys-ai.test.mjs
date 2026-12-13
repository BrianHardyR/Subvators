// Step 3 tests: AI drafting, single questions and translation, against a fake Anthropic API (no tokens spent).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-ai-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0004";
process.env.ANTHROPIC_API_KEY = "sk-ant-test-not-real";
delete process.env.TURSO_DATABASE_URL;

const { resetForTests, db } = await import("../api/_lib/db.js");
const ai = await import("../api/_lib/ai.js");
const { checkDefinition } = await import("../api/_lib/forms.js");
const { POST: route } = await import("../api/router.js");
const login = await import("../api/_routes/auth/login.js");
const password = await import("../api/_routes/auth/password.js");

after(() => { ai.setFetchForTests(null); resetForTests(); rmSync(dir, { recursive: true, force: true }); });

// A fake Anthropic API that streams back whatever JSON the test sets, and records each request.
let reply = {};
let stopReason = "end_turn";
const sent = [];
ai.setFetchForTests(async (url, init) => {
  const body = JSON.parse(init.body);
  sent.push({ url: String(url), body, headers: init.headers });
  const text = JSON.stringify(reply);
  const events = [
    ["message_start", { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(0, 10) } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(10) } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 50 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  const sse = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
});

const base = "https://subvators.test";
const call = (path, body, cookie) => route(new Request(`${base}/api/router?__path=${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": "198.18.0.1", ...(cookie ? { cookie } : {}) } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];

const q = (over) => ({ id: "x", type: "text", text: "?", note: null, required: true, role: null, options: [], other: false, showIf: null, endIf: [], min: null, max: null, ...over });
const DRAFT = {
  title: "Radio listening",
  intro: null,
  notes: [{ question: "Listen Freq", text: "Added a 'never' option that ends the interview." }, { question: "no_such_q", text: "Check the length." }],
  questions: [
    q({ id: "consent", type: "consent", text: "Do you agree to take part?", endIf: ["no"] }),
    q({ id: "gender", type: "one", text: "Gender", role: "gender", options: [{ id: "female", label: "Female" }, { id: "male", label: "Male" }] }),
    q({ id: "Listen Freq", type: "scale", text: "How often do you listen?", options: [{ id: "never", label: "Never" }, { id: "Some Days", label: "Some days" }, { id: "daily", label: "Daily" }], endIf: ["never"] }),
    q({ id: "why_not_daily", type: "text", text: "Why not every day?", required: false, showIf: { question: "Listen Freq", answers: ["Some Days"] } }),
  ],
};

let cookie;
test("setup: sign in", async () => {
  const first = await login.POST(new Request(base + "/api/auth/login", { method: "POST", body: JSON.stringify({ email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }), headers: { "content-type": "application/json" } }));
  const changed = await password.POST(new Request(base + "/api/auth/password", { method: "POST", body: JSON.stringify({ current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }), headers: { "content-type": "application/json", cookie: cookieOf(first) } }));
  cookie = cookieOf(changed);
  assert.ok(cookie);
});

test("AI needs a team sign-in", async () => {
  assert.equal((await call("ai/draft", { id: "radio", brief: "x" })).status, 401);
  assert.equal(sent.length, 0);
});

test("drafting sends the right request and turns the reply into a valid form", async () => {
  reply = DRAFT;
  const res = await call("ai/draft", { id: "radio-2026", mode: "interviewer", brief: "A short survey about radio listening." }, cookie);
  assert.equal(res.status, 200);
  const body = await res.json();
  const r = sent.at(-1).body;
  assert.equal(r.model, "claude-opus-5-5");
  assert.equal(r.stream, true);
  assert.equal(r.fallbacks, "default");
  assert.deepEqual(r.thinking, { type: "adaptive" });
  assert.equal(r.output_config.format.type, "json_schema");
  assert.equal(r.output_config.effort, "high");
  assert.ok(!("temperature" in r) && !JSON.stringify(r.thinking).includes("budget_tokens"));
  assert.match(String(new Headers(sent.at(-1).headers).get("anthropic-beta")), /server-side-fallback-2026-07-01/);
  assert.match(JSON.stringify(r.messages), /radio listening/);

  assert.deepEqual(body.errors, []);
  assert.deepEqual(body.notes, [{ question: "listen_freq", text: "Added a 'never' option that ends the interview." }, { question: null, text: "Check the length." }], "notes attach to the form's ids, or to the whole form");
  const d = body.definition;
  assert.equal(d.id, "radio-2026");
  assert.deepEqual(d.languages, ["en"]);
  assert.equal(d.questions[2].id, "listen_freq", "ids are tidied into the form format");
  assert.equal(d.questions[2].options[1].id, "some_days");
  assert.deepEqual(d.questions[3].showIf, { listen_freq: ["some_days"] }, "references follow the tidied ids");
  assert.equal(d.questions[3].required, undefined);
  assert.deepEqual(d.questions[0].endIf, ["no"]);
});

test("a PDF is sent as a document", async () => {
  reply = DRAFT;
  const res = await call("ai/draft", { id: "radio-pdf", pdf: Buffer.from("%PDF-1.4 test").toString("base64") }, cookie);
  assert.equal(res.status, 200);
  const content = sent.at(-1).body.messages[0].content;
  assert.equal(content[0].type, "document");
  assert.equal(content[0].source.media_type, "application/pdf");
});

test("refusals and cut-off replies give plain messages", async () => {
  stopReason = "refusal";
  let res = await call("ai/draft", { id: "radio-3", brief: "x" }, cookie);
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /declined/);
  stopReason = "max_tokens";
  res = await call("ai/draft", { id: "radio-3", brief: "x" }, cookie);
  assert.match((await res.json()).error, /too long/);
  stopReason = "end_turn";
});

test("adding one question with AI keeps ids unique", async () => {
  const def = (await (await call("ai/draft", { id: "radio-4", brief: "x" }, cookie)).json()).definition;
  reply = { question: q({ id: "gender", type: "one", text: "Main language at home", options: [{ id: "dinka", label: "Dinka" }, { id: "nuer", label: "Nuer" }] }), note: null };
  const res = await call("ai/question", { definition: def, ask: "language spoken at home" }, cookie);
  const body = await res.json();
  assert.equal(body.question.id, "gender_2");
  assert.equal(sent.at(-1).body.output_config.effort, "medium");
});

test("translation fills every text and marks the language as needing a check", async () => {
  reply = DRAFT;
  const def = (await (await call("ai/draft", { id: "radio-5", brief: "x" }, cookie)).json()).definition;
  const items = ai.textsOf(def);
  reply = { items: items.map((i) => ({ key: i.key, text: "SW " + i.text })) };
  const body = await (await call("ai/translate", { definition: def, language: "sw", languageName: "Kiswahili" }, cookie)).json();
  assert.equal(body.missing, 0);
  assert.deepEqual(body.definition.languages, ["en", "sw"]);
  assert.deepEqual(body.definition.needsCheck, ["sw"]);
  assert.equal(body.definition.questions[1].options[0].label.sw, "SW Female");
  assert.ok(body.warnings.some((w) => /sw translation was drafted by AI/.test(w)), "unchecked translations block publishing");
  const checked = { ...body.definition, needsCheck: [] };
  assert.deepEqual(checkDefinition(checked).warnings, []);
  assert.match(sent.at(-1).body.messages[0].content, /Kiswahili/);
});

test("the team's daily AI allowance is enforced", async () => {
  const c = await db();
  await c.batch(Array.from({ length: ai.DAILY_LIMIT }, () => "INSERT INTO rate_events (key) VALUES ('ai')"), "write");
  const before = sent.length;
  const res = await call("ai/draft", { id: "radio-6", brief: "x" }, cookie);
  assert.equal(res.status, 429);
  assert.equal(sent.length, before, "no request reaches the API");
});
