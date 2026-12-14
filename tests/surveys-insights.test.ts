// Step 4 tests: Insights data, sample targets, made-up test answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, get, reply, errorOf, signInAdmin, sampleForm } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { MAX_TEST_ANSWERS } from "../api/_routes/forms/sample-answers.js";
import type { InsightsData, SampleAnswersCleared, SampleAnswersReply } from "../shared/api/insights.js";

const BREAKGLASS = "vercel-breakglass-value-0005";
useTestDatabase("ins", { BREAKGLASS_PASSWORD: BREAKGLASS });

const sample = sampleForm();
let cookie = "";
const data = async (query = ""): Promise<InsightsData> => reply<InsightsData>(await get("insights/data?form=" + sample.id + query, cookie));

test("setup", async () => {
  cookie = await signInAdmin(BREAKGLASS);
  await post("forms", { definition: sample }, cookie);
  assert.equal((await post("forms/publish", { id: sample.id, version: 1 }, cookie)).status, 200);
});

test("Insights data needs a team sign-in", async () => {
  assert.equal((await get("insights/data?form=" + sample.id)).status, 401);
  assert.equal((await post("forms/sample-answers", { id: sample.id })).status, 401);
});

test("made-up answers are test answers only, and refusals are counted but not sent", async () => {
  const add = await reply<SampleAnswersReply>(await post("forms/sample-answers", { id: sample.id, count: 200 }, cookie));
  assert.equal(add.added, 200);
  const real = await data();
  assert.equal(real.counts.total, 0, "nothing in real results");
  assert.equal(real.responses.length, 0);
  const t = await data("&test=1");
  assert.equal(t.counts.total, 200);
  assert.equal(t.responses.length, 200 - t.counts.refused);
  assert.ok(t.responses.every((r) => r.a.consent === "yes"));
  assert.equal(t.definition.id, sample.id);
  assert.ok(t.responses.every((r) => r.lat == null || Math.round(r.lat * 1000) === r.lat * 1000), "locations stay rounded");
  const cleared = await reply<SampleAnswersCleared>(await post("forms/sample-answers", { id: sample.id, clear: true }, cookie));
  assert.equal(cleared.removed, 200);
});

test("made-up refusals keep no location or times, and a form holds a limited number of test answers", async () => {
  await post("forms/sample-answers", { id: sample.id, count: 400 }, cookie);
  const c = await db();
  const placed = await one<{ n: number }>(c, `SELECT COUNT(*) AS n FROM responses WHERE form_id = ? AND consent = 0
    AND (lat IS NOT NULL OR lng IS NOT NULL OR geo_source IS NOT NULL OR country IS NOT NULL OR city IS NOT NULL OR started_at IS NOT NULL)`, [sample.id]);
  assert.equal(Number(placed?.n), 0);
  const fill = await reply<SampleAnswersReply>(await post("forms/sample-answers", { id: sample.id, count: 1000 }, cookie));
  assert.equal(fill.added, 1000);
  await post("forms/sample-answers", { id: sample.id, count: 1000 }, cookie);
  const top = await reply<SampleAnswersReply>(await post("forms/sample-answers", { id: sample.id, count: 1000 }, cookie));
  assert.equal(top.added, MAX_TEST_ANSWERS - 2400, "only what fits is added");
  const full = await post("forms/sample-answers", { id: sample.id, count: 10 }, cookie);
  assert.equal(full.status, 409);
  assert.match(await errorOf(full), /Clear them/);
  assert.equal((await reply<SampleAnswersCleared>(await post("forms/sample-answers", { id: sample.id, clear: true }, cookie))).removed, MAX_TEST_ANSWERS);
});

test("sample targets are saved and validated", async () => {
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 0 } }, cookie)).status, 400);
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 100, by: "gender", groups: { female: -2 } } }, cookie)).status, 400);
  const ok = await post("insights/targets", { form: sample.id, targets: { total: 732, by: "gender", groups: { female: 366, male: 366 }, calc: { population: 50000, margin: 5, confidence: 95 } } }, cookie);
  assert.equal(ok.status, 200);
  const d = await data();
  assert.deepEqual(d.targets?.groups, { female: 366, male: 366 });
  assert.equal(d.targets?.calc?.population, 50000);
});

test("the spreadsheet download can't carry formulas: text starting with = + - @ gets a ' in front", async () => {
  const { csvCell } = await import("../shared/csv.js");
  assert.equal(csvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\tx"), "'\tx");
  assert.equal(csvCell("\rx"), "\"'\rx\"");
  assert.equal(csvCell(-1.2833), "-1.2833");
  assert.equal(csvCell("-36.82"), "-36.82");
  assert.equal(csvCell("plain, text"), "\"plain, text\"");
});
