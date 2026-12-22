// Meaning-based search (api/search.ts) with the word-matching stand-in for the models (SEARCH_FAKE=1).
// Checks what is indexed (and what never is), keeping the index current, scopes and sign-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, getRequest, reply, signInAdmin, sampleForm } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { GET as search } from "../api/search.js";
import { collectDocs, syncIndex, searchIndex, fakeModels, isEmptyAnswer, asNumbers } from "../api/_lib/search.js";
import type { SearchReply, SearchResult, SearchScope } from "../shared/api/search.js";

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

test("a question number (Q4, as Insights shows it) finds that question and its answers first", async () => {
  const num = (id: string): string => "Q" + (sample.questions.findIndex((q) => q.id === id) + 1);
  const q12 = num("q12");
  const qOf = (r: SearchResult | undefined): string | undefined => r?.link?.hash?.replace(/^#q-/, "");
  const hits = await results(q12.toLowerCase());
  assert.equal(hits[0]?.kind, "question", JSON.stringify(hits));
  assert.deepEqual(hits[0]?.link, { page: "questions", hash: "#q-q12", test: false }); // this form has real answers
  assert.match(hits[0]?.sub ?? "", new RegExp("^" + q12 + " · Question in "));
  // Its written answers come next and link to it; nothing numbered Q1x is taken for Q1.
  assert.ok(hits.some((r) => r.kind === "answer" && qOf(r) === "q12" && r.text.startsWith("We need clean water")));
  // A number is a lookup: nothing without it is shown.
  assert.ok(hits.every((r) => qOf(r) === "q12"), JSON.stringify(hits));
  const q1 = await results("Q1", "forms");
  assert.ok(q1.every((r) => !/^Q1\d/.test(r.sub)), JSON.stringify(q1));
  // "Other, please specify" answers belong to their question; a number and words together narrow it.
  assert.ok((await results(num("q2"), "answers")).some((r) => qOf(r) === "q2" && r.text === "Neighbour's phone"));
  // "question 12", "Q 12" and "qn 12" mean the same; a form's name with a number puts that form's question first.
  for (const said of ["question " + q12.slice(1), "Q " + q12.slice(1), "qn " + q12.slice(1)]) assert.equal(qOf((await results(said, "forms"))[0]), "q12", said);
  const named = await results("REF-FMKK " + q12, "forms");
  assert.equal(qOf(named[0]), "q12", JSON.stringify(named));
  assert.equal(asNumbers("faq 7"), "faq 7");
  const both = await results(q12 + " water", "answers");
  assert.equal(both[0]?.text, "We need clean water near block 4", JSON.stringify(both));
});

test("the analysis is searchable: findings, saved models and AI themes, linking to their place in Insights", async () => {
  // A second form with made-up test answers: they carry patterns for "What's related" to find.
  const form = { ...sample, id: "ref-fmkk-analysis" };
  assert.ok((await post("forms", { definition: form }, cookie)).ok);
  // With no answers yet a question has no card in Insights: it opens the form instead.
  const c0 = await db();
  while ((await syncIndex(c0, fakeModels.embed, fakeModels.tag)).pending) { /* index the new form */ }
  const ofForm = async (q: string) => (await searchIndex(c0, q, "forms", fakeModels)).find((r) => r.form === form.id && r.kind === "question");
  const q12num = "Q" + (form.questions.findIndex((q) => q.id === "q12") + 1);
  assert.equal((await ofForm(q12num))?.link, null);
  assert.ok((await post("forms/sample-answers", { id: form.id, count: 300 }, cookie)).ok);
  const q1 = form.questions.find((q) => q.id === "q1");
  const yes = q1?.options?.[0]?.id ?? "";
  assert.ok((await post("insights/models", { form: form.id, models: [{ name: "Who listens weekly", outcome: { id: "q1", kind: "binary", yes: [yes] }, predictors: [{ id: "status", kind: "category" }, { id: "q15", kind: "number" }] }] }, cookie)).ok);
  const c = await db();
  const some = (await c.execute({ sql: "SELECT uid FROM responses WHERE form_id = ? LIMIT 5", args: [form.id] })).rows.map((r) => String(r["uid"]));
  await c.execute({ sql: "INSERT INTO ai_cache (key, kind, result, form_id) VALUES (?, 'themes-saved', ?, ?)", args: [["themes-saved", form.id, "q12", 1, 1].join("|"), JSON.stringify({
    question: "q12", other: false, total: 5, grouped: 5, cached: false, note: null, savedAt: new Date().toISOString(),
    themes: [{ name: "Boreholes and latrines", description: "Answers asking for boreholes, clean water points and latrines.", uids: some, examples: ["Private words of a respondent"] }],
  }), form.id] });

  // Bring the index up to date here: the search endpoint refreshes it at most once a minute.
  const m = fakeModels;
  while ((await syncIndex(c, m.embed, m.tag)).pending) { /* 300 answers take more than one round */ }
  const local = (q: string, scope: SearchScope) => searchIndex(c, q, scope, m);
  try {
    const docs = (await collectDocs(c)).filter((d) => d.form === form.id && ["finding", "model", "theme"].includes(d.kind));
    const findings = docs.filter((d) => d.kind === "finding");
    assert.ok(findings.length > 0, "the made-up answers have links to find");
    assert.ok(docs.every((d) => d.test === 1), "only test answers, so it is marked as test");
    // Nothing about enumerators, and no respondent's own words from theme examples.
    assert.ok(!JSON.stringify(docs).includes("Enumerator") && !JSON.stringify(docs).includes("Private words"));
    assert.match(findings[0]?.sub ?? "", /^Q\d+.* × .* · (Association|Difference between groups|Positive correlation|Negative correlation) · /);

    // With only test answers, a question opens the test answers, where its card is.
    assert.deepEqual((await ofForm(q12num))?.link, { page: "questions", hash: "#q-q12", test: true });
    const themes = await local("boreholes latrines", "analysis");
    assert.equal(themes[0]?.kind, "theme", JSON.stringify(themes));
    assert.deepEqual(themes[0]?.link, { page: "questions", hash: "#q-q12", test: true });
    assert.equal(themes[0]?.test, true);
    const model = (await local("Who listens weekly", "analysis")).find((r) => r.kind === "model");
    assert.deepEqual(model?.link, { page: "analysis", hash: "#model-result", model: "Who listens weekly", test: true });
    assert.match(model?.sub ?? "", /^Model · Q\d+ from Q\d+, Q\d+ · /);
    const f = (await local(findings[0]?.text ?? "", "analysis"))[0];
    assert.equal(f?.kind, "finding");
    assert.match(f?.link?.hash ?? "", /^#rel-.+-.+$/);
    assert.equal(f?.link?.page, "analysis");
    // People without results never get the analysis: the forms scope holds forms and questions only.
    assert.ok((await local("boreholes latrines", "forms")).every((r) => r.kind === "form" || r.kind === "question"));
  } finally {
    await c.execute({ sql: "DELETE FROM responses WHERE form_id = ?", args: [form.id] });
    assert.equal((await post("forms/delete", { id: form.id }, cookie)).status, 200);
  }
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
