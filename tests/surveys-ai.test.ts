// Step 3 tests: AI drafting, single questions and translation, against a fake Anthropic API (no tokens spent).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, reply as replyOf, signInAdmin } from "./helpers.js";
import { db } from "../api/_lib/db.js";
import * as ai from "../api/_lib/ai.js";
import { checkDefinition } from "../api/_lib/forms.js";
import type { AiDraftReply, AiQuestionReply, AiTranslateReply } from "../shared/api/ai.js";

const BREAKGLASS = "vercel-breakglass-value-0004";
useTestDatabase("ai", { BREAKGLASS_PASSWORD: BREAKGLASS, ANTHROPIC_API_KEY: "sk-ant-test-not-real" });
after(() => { ai.setFetchForTests(null); });

// What the tests read back from each request sent to the fake API.
type DocumentBlock = { type: string; source: { media_type: string } };
type SentBody = {
  model: string;
  stream: boolean;
  fallbacks: string;
  thinking: Record<string, unknown>;
  temperature?: number;
  output_config: { format: { type: string }; effort: string };
  messages: { content: string | DocumentBlock[] }[];
};
type Sent = { url: string; body: SentBody; headers: RequestInit["headers"] };

// A fake Anthropic API that streams back whatever JSON the test sets, and records each request.
let reply: unknown = {};
let stopReason = "end_turn";
const sent: Sent[] = [];
const last = (): Sent => { const s = sent.at(-1); assert.ok(s, "a request was sent"); return s; };
ai.setFetchForTests(async (url, init) => {
  const body = JSON.parse(String(init?.body)) as SentBody;
  sent.push({ url: String(url), body, headers: init?.headers });
  const text = JSON.stringify(reply);
  const events: [string, unknown][] = [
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

const call = (path: string, body: unknown, cookie = ""): Promise<Response> => post(path, body, cookie, { "x-forwarded-for": "198.18.0.1" });
const draft = async (body: unknown): Promise<AiDraftReply> => replyOf<AiDraftReply>(await call("ai/draft", body, cookie));

const q = (over: Record<string, unknown>): Record<string, unknown> => ({ id: "x", type: "text", text: "?", note: null, required: true, role: null, options: [], other: false, showIf: null, endIf: [], min: null, max: null, ...over });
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

let cookie = "";
test("setup: sign in", async () => {
  cookie = await signInAdmin(BREAKGLASS);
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
  const body = await replyOf<AiDraftReply>(res);
  const r = last().body;
  assert.equal(r.model, "claude-opus-5-5");
  assert.equal(r.stream, true);
  assert.equal(r.fallbacks, "default");
  assert.deepEqual(r.thinking, { type: "adaptive" });
  assert.equal(r.output_config.format.type, "json_schema");
  assert.equal(r.output_config.effort, "high");
  assert.ok(!("temperature" in r) && !JSON.stringify(r.thinking).includes("budget_tokens"));
  assert.match(String(new Headers(last().headers).get("anthropic-beta")), /server-side-fallback-2026-07-01/);
  assert.match(JSON.stringify(r.messages), /radio listening/);

  assert.deepEqual(body.errors, []);
  assert.deepEqual(body.notes, [{ question: "listen_freq", text: "Added a 'never' option that ends the interview." }, { question: null, text: "Check the length." }], "notes attach to the form's ids, or to the whole form");
  const d = body.definition;
  assert.equal(d.id, "radio-2026");
  assert.deepEqual(d.languages, ["en"]);
  assert.equal(d.questions[2]?.id, "listen_freq", "ids are tidied into the form format");
  assert.equal(d.questions[2]?.options?.[1]?.id, "some_days");
  assert.deepEqual(d.questions[3]?.showIf, { listen_freq: ["some_days"] }, "references follow the tidied ids");
  assert.equal(d.questions[3]?.required, undefined);
  assert.deepEqual(d.questions[0]?.endIf, ["no"]);
});

test("a PDF is sent as a document", async () => {
  reply = DRAFT;
  const res = await call("ai/draft", { id: "radio-pdf", pdf: Buffer.from("%PDF-1.4 test").toString("base64") }, cookie);
  assert.equal(res.status, 200);
  const content = last().body.messages[0]?.content;
  assert.ok(Array.isArray(content));
  assert.equal(content[0]?.type, "document");
  assert.equal(content[0]?.source.media_type, "application/pdf");
});

test("refusals and cut-off replies give plain messages", async () => {
  stopReason = "refusal";
  let res = await call("ai/draft", { id: "radio-3", brief: "x" }, cookie);
  assert.equal(res.status, 422);
  assert.match((await replyOf<{ error: string }>(res)).error, /declined/);
  stopReason = "max_tokens";
  res = await call("ai/draft", { id: "radio-3", brief: "x" }, cookie);
  assert.match((await replyOf<{ error: string }>(res)).error, /too long/);
  stopReason = "end_turn";
});

test("adding one question with AI keeps ids unique", async () => {
  const def = (await draft({ id: "radio-4", brief: "x" })).definition;
  reply = { question: q({ id: "gender", type: "one", text: "Main language at home", options: [{ id: "dinka", label: "Dinka" }, { id: "nuer", label: "Nuer" }] }), note: null };
  const res = await call("ai/question", { definition: def, ask: "language spoken at home" }, cookie);
  const body = await replyOf<AiQuestionReply>(res);
  assert.equal(body.question.id, "gender_2");
  assert.equal(last().body.output_config.effort, "medium");
});

test("translation fills every text and marks the language as needing a check", async () => {
  reply = DRAFT;
  const def = (await draft({ id: "radio-5", brief: "x" })).definition;
  const items = ai.textsOf(def);
  reply = { items: items.map((i) => ({ key: i.key, text: "SW " + i.text })) };
  const body = await replyOf<AiTranslateReply>(await call("ai/translate", { definition: def, language: "sw", languageName: "Kiswahili" }, cookie));
  assert.equal(body.missing, 0);
  assert.deepEqual(body.definition.languages, ["en", "sw"]);
  assert.deepEqual(body.definition.needsCheck, ["sw"]);
  assert.equal(body.definition.questions[1]?.options?.[0]?.label["sw"], "SW Female");
  assert.ok(body.warnings.some((w) => /sw translation was drafted by AI/.test(w)), "unchecked translations block publishing");
  const checked = { ...body.definition, needsCheck: [] };
  assert.deepEqual(checkDefinition(checked).warnings, []);
  assert.match(String(last().body.messages[0]?.content), /Kiswahili/);
});

test("the team's daily AI allowance is enforced", async () => {
  const c = await db();
  await c.batch(Array.from({ length: ai.DAILY_LIMIT }, () => "INSERT INTO rate_events (key) VALUES ('ai')"), "write");
  const before = sent.length;
  const res = await call("ai/draft", { id: "radio-6", brief: "x" }, cookie);
  assert.equal(res.status, 429);
  assert.equal(sent.length, before, "no request reaches the API");
});
