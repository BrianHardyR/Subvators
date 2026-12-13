// Ratings with their own range (e.g. 1 to 5), end to end: AI drafting, saving and publishing,
// made-up test answers, answers sent from phones, a later version with another range, and Insights data.
// Older forms with no range must keep working as 0 to 10.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post as send, get as fetchGet, reply as replyOf, signInAdmin } from "./helpers.js";
import * as ai from "../api/_lib/ai.js";
import { checkDefinition } from "../api/_lib/forms.js";
import { makeAnswers } from "../api/_lib/sample-answers.js";
import type { FormDefinition, Question } from "../shared/form.js";
import type { AiDraftReply } from "../shared/api/ai.js";
import type { PublicFormReply, Submitted } from "../shared/api/public.js";
import type { InsightsData } from "../shared/api/insights.js";

const BREAKGLASS = "vercel-breakglass-value-0011";
useTestDatabase("rate", { BREAKGLASS_PASSWORD: BREAKGLASS, ANTHROPIC_API_KEY: "sk-ant-test-not-real" });
after(() => { ai.setFetchForTests(null); });

let reply: unknown = {};
ai.setFetchForTests(async (_url, init) => {
  const body = JSON.parse(String(init?.body)) as { model: string };
  const events: [string, unknown][] = [
    ["message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: JSON.stringify(reply) } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
});

let cookie = "";
const post = (path: string, body: unknown): Promise<Response> => send(path, body, cookie);
const get = (path: string): Promise<Response> => fetchGet(path, cookie);
const data = async (query: string): Promise<InsightsData> => replyOf<InsightsData>(await get("insights/data?form=" + def.id + query));
const q = (o: Record<string, unknown>): Record<string, unknown> => ({ note: null, required: true, role: null, options: [], other: false, showIf: null, endIf: [], min: null, max: null, ...o });
const question = (d: Pick<FormDefinition, "questions">, id: string): Question => { const found = d.questions.find((x) => x.id === id); assert.ok(found, id); return found; };

test("setup: sign in", async () => {
  cookie = await signInAdmin(BREAKGLASS);
  assert.ok(cookie);
});

let def: FormDefinition;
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
  def = (await replyOf<AiDraftReply>(res)).definition;
  const signal = question(def, "signal"), rec = question(def, "recommend");
  assert.deepEqual([signal.min, signal.max], [1, 5]);
  assert.ok(!("min" in rec) && !("max" in rec), "no range means 0 to 10");
  assert.deepEqual(checkDefinition(def).errors, []);
});

test("saving and publishing a form with a 1 to 5 rating and words at its ends", async () => {
  question(def, "signal").lowLabel = { en: "Very weak" };
  question(def, "signal").highLabel = { en: "Very strong" };
  const saved = await post("forms", { definition: def });
  assert.ok([200, 201].includes(saved.status), await saved.clone().text());
  assert.equal((await post("forms/publish", { id: def.id, version: 1, override: true })).status, 200);
  const pub = await replyOf<PublicFormReply>(await get("public/form?id=" + def.id));
  const s = question(pub.form, "signal");
  assert.deepEqual([s.min, s.max, s.lowLabel?.["en"], s.highLabel?.["en"]], [1, 5, "Very weak", "Very strong"], "phones get the range and words");
});

test("made-up test answers stay inside each rating's range", async () => {
  const list = makeAnswers(def, 400);
  const sig = list.map((r) => r.answers["signal"]).filter((v) => v != null), rec = list.map((r) => r.answers["recommend"]).filter((v) => v != null);
  assert.ok(sig.length > 300 && rec.length > 300);
  assert.ok(sig.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5), "1 to 5");
  assert.ok(rec.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 10), "0 to 10");
  assert.ok(new Set(sig).size >= 4 && new Set(rec).size >= 6, "spread across the range");
  const r = await post("forms/sample-answers", { id: def.id, count: 80 });
  assert.equal(r.status, 200);
});

const one = (n: number, answers: Record<string, unknown>, version = 1) => ({ uid: "rate-uid-" + String(n).padStart(6, "0"), version, lang: "en", started: new Date().toISOString(), finished: new Date().toISOString(), complete: true, answers });
test("phones: answers inside the range are kept, outside it are refused", async () => {
  const submit = async (list: unknown[]): Promise<Submitted> => replyOf<Submitted>(await send("public/submit", { form: def.id, responses: list }, "", { "x-forwarded-for": "192.0.2.10" }));
  const r = await submit([
    one(1, { gender: "female", signal: 1, recommend: 0 }),
    one(2, { gender: "male", signal: 5, recommend: 10 }),
    one(3, { gender: "female", signal: 0, recommend: 5 }),
    one(4, { gender: "male", signal: 6, recommend: 5 }),
    one(5, { gender: "male", signal: 3, recommend: 11 }),
    one(6, { gender: "male", signal: "4", recommend: 7 }),
  ]);
  assert.deepEqual(r.accepted.sort(), ["rate-uid-000001", "rate-uid-000002", "rate-uid-000006"]);
  assert.equal(r.rejected.length, 3);
  assert.ok(r.rejected.find((x) => x.uid === "rate-uid-000003")?.reason.includes("1 to 5"));
});

test("a later version with another range: each answer is checked against its own version", async () => {
  const v2 = structuredClone(def);
  Object.assign(question(v2, "signal"), { min: 0, max: 10 });
  delete question(v2, "signal").lowLabel;
  assert.ok([200, 201].includes((await post("forms", { definition: v2 })).status));
  assert.equal((await post("forms/publish", { id: def.id, version: 2, override: true })).status, 200);
  const r = await replyOf<Submitted>(await send("public/submit", { form: def.id, responses: [one(10, { gender: "female", signal: 9, recommend: 9 }, 2), one(11, { gender: "female", signal: 9, recommend: 9 }, 1), one(12, { gender: "male", signal: 4, recommend: 2 }, 1)] }, "", { "x-forwarded-for": "192.0.2.11" }));
  assert.deepEqual(r.accepted.sort(), ["rate-uid-000010", "rate-uid-000012"], "9 fits version 2's 0 to 10, not version 1's 1 to 5");
});

test("Insights data: real answers carry their numbers, test answers stay apart, both versions together", async () => {
  const real = await data("&version=all");
  const vals = real.responses.map((r) => [r.v, r.a["signal"]]);
  assert.deepEqual(vals.sort(), [[1, 1], [1, 4], [1, 4], [1, 5], [2, 9]].sort((a, b) => String(a).localeCompare(String(b))).sort());
  assert.ok(question(real.definition, "signal").max === 10, "all versions use the newest wording");
  const v1 = await data("&version=1");
  assert.deepEqual(question(v1.definition, "signal").max, 5);
  const test1 = await data("&version=1&test=1");
  assert.equal(test1.responses.length, 80, "made-up answers only under test");
  assert.ok(test1.responses.every((r) => { const v = r.a["signal"]; return v == null || (typeof v === "number" && v >= 1 && v <= 5); }));
});

test("models can predict a rating or use it as a predictor", async () => {
  const models = [
    { name: "Signal by gender", outcome: { id: "signal", kind: "number" }, predictors: [{ id: "gender", kind: "category" }] },
    { name: "Recommend by signal", outcome: { id: "recommend", kind: "number" }, predictors: [{ id: "signal", kind: "number" }] },
  ];
  const r = await post("insights/models", { form: def.id, models });
  assert.equal(r.status, 200, await r.clone().text());
  const d = await data("&test=1");
  assert.equal(d.models.length, 2);
});
