// Meaning-based search (api/search.ts) with the word-matching stand-in for the models (SEARCH_FAKE=1).
// Checks what is indexed (and what never is), keeping the index current, scopes and sign-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, getRequest, reply, signInAdmin, sampleForm } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { GET as search } from "../api/search.js";
import { collectDocs, syncIndex, searchIndex, fakeModels, isEmptyAnswer } from "../api/_lib/search.js";
import type { SearchReply, SearchScope } from "../shared/api/search.js";

const BREAKGLASS = "vercel-breakglass-value-0007";
useTestDatabase("search", { BREAKGLASS_PASSWORD: BREAKGLASS, SEARCH_FAKE: "1" });

const sample = sampleForm();
let cookie = "";
const find = (q: string, scope: SearchScope = "all"): Promise<Response> => search(getRequest(`search?q=${encodeURIComponent(q)}&scope=${scope}`, { cookie }));
const results = async (q: string, scope: SearchScope = "all") => (await reply<SearchReply>(await find(q, scope))).results;
let n = 0;
async function answer(answers: Record<string, unknown>, { consent = 1, test = 0 } = {}): Promise<void> {
  const c = await db();
  await c.execute({ sql: "INSERT INTO responses (uid, form_id, version, consent, complete, answers, is_test, lat, lng) VALUES (?, ?, 1, ?, 1, ?, ?, 3.71, 34.86)", args: ["r" + ++n, sample.id, consent, JSON.stringify(answers), test] });
}

test("search needs a team sign-in", async () => {
  assert.equal((await find("water")).status, 401);
});

test("forms, questions and consented written answers are indexed; nothing else is", async () => {
  cookie = await signInAdmin(BREAKGLASS);
  assert.ok((await post("forms", { definition: sample }, cookie)).ok);
  await answer({ consent: "yes", gender: "female", q12: "We need clean water near block 4", q2: ["other"], q2_other: "Neighbour's phone" });
  await answer({ consent: "yes", q12: "The music shows are too short" }, { test: 1 });
  await answer({ consent: "no", q12: "Secret text from someone who said no" }, { consent: 0 });
  // Non-answers say nothing, and the reranker scores them as matches for almost any query.
  await answer({ consent: "yes", q12: "N/A", q2: ["other"], q2_other: "none" });
  await answer({ consent: "yes", q12: "Don't know." });
  const docs = await collectDocs(await db());
  const answers = docs.filter((d) => d.kind === "answer").map((d) => d.text);
  assert.deepEqual(answers.sort(), ["Neighbour's phone", "The music shows are too short", "We need clean water near block 4"]);
  // Choice answers (option ids) and declined interviews are never indexed.
  assert.ok(!answers.some((t) => t === "female" || t.includes("Secret")));
  assert.ok(docs.some((d) => d.kind === "form" && d.text === sample.title["en"]));
  assert.equal(docs.filter((d) => d.kind === "question").length, sample.questions.length);
});

test("search finds answers and questions, with scopes and test answers marked", async () => {
  const res = await find("clean water");
  assert.equal(res.status, 200);
  const all = (await reply<SearchReply>(res)).results;
  const hit = all.find((r) => r.text === "We need clean water near block 4");
  assert.ok(hit, JSON.stringify(all));
  assert.equal(hit.kind, "answer");
  assert.equal(hit.form, sample.id);
  assert.match(hit.sub, /REF-FMKK/);
  assert.ok(all.findIndex((r) => r === hit) < all.findIndex((r) => r.text.includes("music")) || !all.some((r) => r.text.includes("music")));
  const onlyForms = await results("clean water", "forms");
  assert.ok(onlyForms.every((r) => r.kind !== "answer"));
  const music = await results("music shows", "answers");
  assert.equal(music.find((r) => r.text.includes("music shows"))?.test, true);
  // Nothing about locations is ever returned.
  assert.ok(!JSON.stringify(all).includes("34.86"));
});

test("the index follows changes: new answers are added and deleted forms disappear", async () => {
  const c = await db();
  const m = fakeModels;
  await answer({ consent: "yes", q13: "Long queues at the water point" });
  const s = await syncIndex(c, m.embed, m.tag);
  assert.equal(s.indexed, 1);
  assert.equal((await syncIndex(c, m.embed, m.tag)).indexed, 0); // nothing new, nothing embedded again
  assert.ok((await searchIndex(c, "queues water point", "answers", m)).some((r) => r.text.startsWith("Long queues")));
  // A live form with real answers can't be deleted (a safeguard), so remove the made-up ones first.
  await c.execute({ sql: "DELETE FROM responses WHERE form_id = ?", args: [sample.id] });
  assert.equal((await post("forms/delete", { id: sample.id }, cookie)).status, 200);
  assert.deepEqual(await searchIndex(c, "water", "all", m), []);
  // Deleting a form removes its index entries straight away, not at the next sync.
  assert.equal((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM search_index"))?.n, 0);
  assert.equal((await syncIndex(c, m.embed, m.tag)).indexed, 0);
});

test("wildcards in a query are plain text, and short or empty queries return nothing", async () => {
  assert.deepEqual(await results("%"), []);
  assert.deepEqual(await results("_"), []);
  assert.deepEqual(await results(""), []);
});

test("non-answers like N/A are recognised; real short answers are not", () => {
  for (const t of ["N/A", "n/a.", "NA", "None", "nil", "No", "-", "...", "Not applicable", "dont know", "I don't know"]) assert.ok(isEmptyAnswer(t), t);
  for (const t of ["Water", "No water at night", "None of the programmes are in Nuer", "NGO radio"]) assert.ok(!isEmptyAnswer(t), t);
});
