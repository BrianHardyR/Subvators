// Step 5 tests: saved models per form, AI themes for written answers, AI explanations of model results.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post as send, get as fetchGet, reply as replyOf, errorOf, signInAdmin, sampleForm } from "./helpers.js";
import * as ai from "../api/_lib/ai.js";
import { cleanAnalysis, DEFAULTS } from "../api/_routes/insights/analysis.js";
import type { AiExplainReply, AiThemesReply } from "../shared/api/ai.js";
import type { AnalysisValues, InsightsData } from "../shared/api/insights.js";
import "../insights/stats.js";

const BREAKGLASS = "vercel-breakglass-value-0007";
useTestDatabase("ana", { BREAKGLASS_PASSWORD: BREAKGLASS, ANTHROPIC_API_KEY: "sk-ant-test-not-real" });
after(() => { ai.setFetchForTests(null); });

// The browser statistics are a script that sets a global; the parts used here.
type Stats = {
  defaults(): AnalysisValues;
  configure(values: Partial<AnalysisValues> | null): void;
  alpha(): number;
  stars(p: number): string;
  gloss(p: number): string;
  effectLabel(r: { test: string; effect: number; k?: number }): string;
};
const SVStats = (globalThis as unknown as { SVStats: Stats }).SVStats;

let reply: unknown = {};
const sent: { model: string; messages: unknown }[] = [];
const lastSent = () => { const s = sent.at(-1); assert.ok(s, "a request was sent"); return s; };
ai.setFetchForTests(async (_url, init) => {
  const body = JSON.parse(String(init?.body)) as { model: string; messages: unknown };
  sent.push(body);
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

const sample = sampleForm();
let cookie = "";
const post = (path: string, body: unknown): Promise<Response> => send(path, body, cookie);
const get = (path: string): Promise<Response> => fetchGet(path, cookie);
const data = async (query: string): Promise<InsightsData> => replyOf<InsightsData>(await get("insights/data?form=" + sample.id + query));
const themes = async (body: unknown): Promise<AiThemesReply> => replyOf<AiThemesReply>(await post("ai/themes", body));
const textQ = sample.questions.find((q) => q.type === "text");
const otherQ = sample.questions.find((q) => q.other);
assert.ok(textQ && otherQ, "the sample has a written question and an Other option");
const textId = textQ.id;

test("setup", async () => {
  cookie = await signInAdmin(BREAKGLASS);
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
  const d = await data("&test=1");
  assert.equal(d.targets, null);
  assert.deepEqual(d.models, [model]);
});

test("themes: answers are read on the server, grouped, mapped back to interviews, and cached", async () => {
  reply = { themes: [{ name: "News", description: "News in our language", items: [0, 1, 2, 999] }, { name: "Health", description: "Health talks", items: [2, 3] }], note: null };
  const res = await post("ai/themes", { form: sample.id, question: textId, version: 1, test: true });
  assert.equal(res.status, 200, await res.clone().text());
  const r = await replyOf<AiThemesReply>(res);
  assert.equal(r.themes.length, 2);
  assert.equal(r.themes[0]?.uids.length, 3, "out-of-range numbers are dropped");
  assert.deepEqual(r.themes[1]?.uids.length, 1, "an answer belongs to one theme only");
  assert.ok(r.themes[0]?.examples[0]?.startsWith("Made-up answer"));
  const prompt = JSON.stringify(lastSent().messages);
  assert.ok(prompt.includes("Made-up answer") && !prompt.includes("sample-"), "answer text is sent, interview ids are not");
  const calls = sent.length;
  const again = await themes({ form: sample.id, question: textId, version: 1, test: true });
  assert.equal(again.cached, true); assert.equal(sent.length, calls, "no second AI call");
  assert.equal((await post("ai/themes", { form: sample.id, question: "gender", version: 1, test: true })).status, 400);
  // Saved: the Insights data brings the grouping back (same version, test answers), and only there.
  const d = await data("&test=1&version=1");
  assert.equal(d.themes[textId]?.themes.length, 2);
  assert.ok(d.themes[textId]?.savedAt);
  assert.deepEqual((await data("&version=1")).themes, {}, "real answers don't show test themes");
  assert.deepEqual((await data("&test=1&version=all")).themes, {}, "all versions is its own grouping");
  // Regenerate: asks the AI again even though the answers haven't changed, and replaces the saved one.
  reply = { themes: [{ name: "Music", description: "Music shows", items: [0, 1] }], note: null };
  const fresh = await themes({ form: sample.id, question: textId, version: 1, test: true, fresh: true });
  assert.equal(fresh.cached, false); assert.equal(sent.length, calls + 1);
  assert.equal((await data("&test=1&version=1")).themes[textId]?.themes[0]?.name, "Music");
});

test("explain: only the results table is sent", async () => {
  reply = { summary: "Women are more likely to listen daily.", points: ["Gender matters most."], cautions: ["Small sample."] };
  const model = { kind: "logistic", outcome: "Listens daily", respondents: 110, leftOut: 10, fit: "pseudo R2 0.05", rows: [{ question: "Gender", answer: "Male", reference: "Female", estimate: 0.5, low: 0.3, high: 0.8, p: 0.003, count: 50, secret: "x" }] };
  const r = await replyOf<AiExplainReply>(await post("ai/explain", { model }));
  assert.equal(r.summary, "Women are more likely to listen daily.");
  const prompt = JSON.stringify(lastSent().messages);
  assert.ok(prompt.includes("Listens daily") && !prompt.includes("secret"), "unknown fields are dropped");
  assert.equal((await post("ai/explain", { model: { rows: [] } })).status, 400);
});

test("analysis values: defaults until changed, saved per form, checked, reset, and team-only", async () => {
  // Same defaults as the browser's statistics, so a new form starts identical on both sides.
  assert.deepEqual(SVStats.defaults(), DEFAULTS);

  const query = "&version=1&test=1";
  assert.equal((await data(query)).analysis, null, "a new form uses the defaults");

  const mine = { stars: [0.1, 0.05, 0.01], v: [0.1, 0.2, 0.3], rho: [0.1, 0.3, 0.5], eps: [0.01, 0.06, 0.14], minN: 30 };
  const saved = await post("insights/analysis", { form: sample.id, analysis: mine });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.deepEqual((await data(query)).analysis, mine);
  // Saving values keeps the saved models (same settings row).
  assert.ok(Array.isArray((await data(query)).models));

  // A partial change fills the rest from the defaults.
  assert.deepEqual(cleanAnalysis({ v: [0.2, 0.4, 0.6] }), { ...DEFAULTS, v: [0.2, 0.4, 0.6] });
  const refused: [unknown, RegExp][] = [
    [{ stars: [0.01, 0.05, 0.001] }, /smaller than the one before/],
    [{ stars: [0.5, 0.01, 0.001] }, /between 0 and 0.2/],
    [{ v: [0.3, 0.2, 0.5] }, /must rise/],
    [{ rho: [0.1, 0.3, 1.2] }, /must rise/],
    [{ eps: [0.01, "x", 0.14] }, /use numbers/],
    [{ eps: [0.01, 0.06] }, /three values/],
    [{ minN: 5 }, /10 to 1000/],
    [{ minN: 20.5 }, /whole number/],
  ];
  for (const [bad, msg] of refused) {
    const r = await post("insights/analysis", { form: sample.id, analysis: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(await errorOf(r), msg);
  }
  assert.deepEqual((await data(query)).analysis, mine, "a refused change leaves the saved values alone");

  assert.equal((await post("insights/analysis", { form: sample.id, analysis: null })).status, 200);
  assert.equal((await data(query)).analysis, null, "reset goes back to the defaults");
  assert.equal((await post("insights/analysis", { form: "no-such-form", analysis: null })).status, 404);

  const saveCookie = cookie; cookie = "";
  assert.equal((await post("insights/analysis", { form: sample.id, analysis: mine })).status, 401);
  cookie = saveCookie;
});

test("changed values change the labels, stars and readings in the browser statistics", async () => {
  const S = SVStats;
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
