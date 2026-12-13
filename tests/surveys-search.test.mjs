// Meaning-based search (api/search.js) with the word-matching stand-in for the models (SEARCH_FAKE=1).
// Checks what is indexed (and what never is), keeping the index current, scopes and sign-in.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-search-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0007";
process.env.SEARCH_FAKE = "1";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST } = await import("../api/router.js");
const { GET: search } = await import("../api/search.js");
const { collectDocs, syncIndex, searchIndex, fakeModels, isEmptyAnswer } = await import("../api/_lib/search.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let cookie = "";
const post = (path, body) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", cookie } }));
const find = (q, scope = "all") => search(new Request(`${base}/api/search?q=${encodeURIComponent(q)}&scope=${scope}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
let n = 0;
async function answer(answers, { consent = 1, test = 0 } = {}) {
  const c = await db();
  await c.execute({ sql: "INSERT INTO responses (uid, form_id, version, consent, complete, answers, is_test, lat, lng) VALUES (?, ?, 1, ?, 1, ?, ?, 3.71, 34.86)", args: ["r" + ++n, sample.id, consent, JSON.stringify(answers), test] });
}

test("search needs a team sign-in", async () => {
  assert.equal((await find("water")).status, 401);
});

test("forms, questions and consented written answers are indexed; nothing else is", async () => {
  cookie = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  cookie = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  assert.ok((await post("forms", { definition: sample })).ok);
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
  assert.ok(docs.some((d) => d.kind === "form" && d.text === sample.title.en));
  assert.equal(docs.filter((d) => d.kind === "question").length, sample.questions.length);
});

test("search finds answers and questions, with scopes and test answers marked", async () => {
  const res = await find("clean water");
  assert.equal(res.status, 200);
  const all = (await res.json()).results;
  const hit = all.find((r) => r.text === "We need clean water near block 4");
  assert.ok(hit, JSON.stringify(all));
  assert.equal(hit.kind, "answer");
  assert.equal(hit.form, sample.id);
  assert.match(hit.sub, /REF-FMKK/);
  assert.ok(all.findIndex((r) => r === hit) < all.findIndex((r) => r.text.includes("music")) || !all.some((r) => r.text.includes("music")));
  const onlyForms = (await (await find("clean water", "forms")).json()).results;
  assert.ok(onlyForms.every((r) => r.kind !== "answer"));
  const music = (await (await find("music shows", "answers")).json()).results;
  assert.equal(music.find((r) => r.text.includes("music shows")).test, true);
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
  assert.equal((await post("forms/delete", { id: sample.id })).status, 200);
  assert.deepEqual(await searchIndex(c, "water", "all", m), []);
  // Deleting a form removes its index entries straight away, not at the next sync.
  assert.equal(Number((await c.execute("SELECT COUNT(*) AS n FROM search_index")).rows[0].n), 0);
  assert.equal((await syncIndex(c, m.embed, m.tag)).indexed, 0);
});

test("wildcards in a query are plain text, and short or empty queries return nothing", async () => {
  assert.deepEqual((await (await find("%")).json()).results, []);
  assert.deepEqual((await (await find("_")).json()).results, []);
  assert.deepEqual((await (await find("")).json()).results, []);
});

test("non-answers like N/A are recognised; real short answers are not", () => {
  for (const t of ["N/A", "n/a.", "NA", "None", "nil", "No", "-", "...", "Not applicable", "dont know", "I don't know"]) assert.ok(isEmptyAnswer(t), t);
  for (const t of ["Water", "No water at night", "None of the programmes are in Nuer", "NGO radio"]) assert.ok(!isEmptyAnswer(t), t);
});
