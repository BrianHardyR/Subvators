// Step 2 tests: form checks, drafts and publishing, enumerator codes, sending answers from phones.
// Run with: npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-forms-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0002";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { checkDefinition, cleanAnswers } = await import("../api/_lib/forms.js");
const login = await import("../api/_routes/auth/login.js");
const password = await import("../api/_routes/auth/password.js");
const forms = await import("../api/_routes/forms/index.js");
const getForm = await import("../api/_routes/forms/get.js");
const publish = await import("../api/_routes/forms/publish.js");
const enumerators = await import("../api/_routes/forms/enumerators.js");
const publicForm = await import("../api/_routes/public/form.js");
const enumLogin = await import("../api/_routes/public/enumerator.js");
const submit = await import("../api/_routes/public/submit.js");

after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let ip = 1;
const req = (path, body, headers = {}) => new Request(base + path, {
  method: body === undefined ? "GET" : "POST",
  body: body === undefined ? undefined : JSON.stringify(body),
  headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${ip++}`, ...headers },
});
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const uid = (n) => "test-uid-" + String(n).padStart(6, "0");
const full = { consent: "yes", gender: "female", age: "o_25_32", place: sample.questions.find((q) => q.id === "place").options[0].id, status: sample.questions.find((q) => q.id === "status").options[0].id, q1: sample.questions.find((q) => q.id === "q1").options.find((o) => o.id !== "never").id };

let admin;
test("setup: sign in as the team", async () => {
  const first = await login.POST(req("/api/auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }));
  const changed = await password.POST(req("/api/auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }, { cookie: cookieOf(first) }));
  assert.equal(changed.status, 200);
  admin = { cookie: cookieOf(changed) };
});

test("the REF-FMKK sample passes every check", () => {
  assert.deepEqual(checkDefinition(sample), { errors: [], warnings: [] });
});

test("form checks catch real mistakes", () => {
  const bad = structuredClone(sample);
  bad.questions[1].options.push({ id: "female", label: { en: "Again" } });
  bad.questions[3].showIf = { q15: "yes" }; // refers to a later question
  bad.languages = ["en", "sw"];
  const { errors, warnings } = checkDefinition(bad);
  assert.ok(errors.some((e) => /female/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /q15/.test(e)), errors.join("\n"));
  assert.ok(warnings.length > 0, "missing Kiswahili text should warn");
});

test("a form can make any of its questions a respondent detail", () => {
  const def = structuredClone(sample);
  const q = def.questions.find((x) => x.type === "one" && !x.role);
  q.role = q.id; // its own detail, beside the built-in gender, age, place and status
  assert.deepEqual(checkDefinition(def).errors, []);
  q.role = "Not A Name!";
  assert.ok(checkDefinition(def).errors.some((e) => /respondent detail/.test(e)));
});

test("answers are cleaned against the form", () => {
  assert.ok(cleanAnswers(sample, { ...full, gender: "robot" }).error);
  const { clean } = cleanAnswers(sample, { ...full, q6b: "hidden question" });
  assert.equal(clean.q6b, undefined, "answers to questions that were not shown are dropped");
});

test("ratings can use their own range, and answers must fall inside it", () => {
  const form = (q) => ({ id: "rating-test", mode: "self", languages: ["en", "sw"], title: { en: "R", sw: "R" }, questions: [{ id: "r", type: "score", text: { en: "Rate it", sw: "Kadiria" }, ...q }] });
  // Older forms with no range mean 0 to 10.
  assert.deepEqual(checkDefinition(form({})).errors, []);
  assert.equal(cleanAnswers(form({}), { r: 10 }).clean.r, 10);
  assert.ok(cleanAnswers(form({}), { r: 11 }).error);
  // 1 to 5 with words at the ends (missing translation is a warning, not an error).
  const five = form({ min: 1, max: 5, lowLabel: { en: "Very poor" }, highLabel: { en: "Excellent", sw: "Bora" } });
  const c = checkDefinition(five);
  assert.deepEqual(c.errors, []);
  assert.ok(c.warnings.some((w) => /lowest number has no sw/.test(w)));
  assert.equal(cleanAnswers(five, { r: 5 }).clean.r, 5);
  assert.ok(cleanAnswers(five, { r: 0 }).error, "0 is below a 1 to 5 rating");
  assert.ok(cleanAnswers(five, { r: 6 }).error);
  assert.ok(cleanAnswers(five, { r: 2.5 }).error);
  // Ranges that can't work are refused.
  for (const bad of [{ min: 5, max: 5 }, { min: 6, max: 2 }, { min: 0, max: 30 }, { min: 1.5, max: 5 }, { min: -1, max: 5 }, { min: 90, max: 120 }]) {
    assert.ok(checkDefinition(form(bad)).errors.length, JSON.stringify(bad));
  }
  assert.ok(checkDefinition(form({ min: 1, max: 5, lowLabel: { sw: "Mbaya" } })).errors.some((e) => /lowest number needs en text/.test(e)));
});

test("forms need a team sign-in", async () => {
  assert.equal((await forms.GET(req("/api/forms"))).status, 401);
  assert.equal((await forms.POST(req("/api/forms", { definition: sample }))).status, 401);
});

test("a draft is private until published, then a change becomes a new version", async () => {
  const saved = await forms.POST(req("/api/forms", { definition: sample }, admin));
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).version, 1);
  // Saving again edits the same draft.
  assert.equal((await (await forms.POST(req("/api/forms", { definition: sample }, admin))).json()).version, 1);

  assert.equal((await publicForm.GET(req("/api/public/form?id=ref-fmkk-sample"))).status, 404);
  assert.equal((await publicForm.GET(req("/api/public/form?id=ref-fmkk-sample&preview=1"))).status, 401);
  assert.equal((await publicForm.GET(req("/api/public/form?id=ref-fmkk-sample&preview=1", undefined, admin))).status, 200);

  const pub = await publish.POST(req("/api/forms/publish", { id: "ref-fmkk-sample", version: 1 }, admin));
  assert.equal(pub.status, 200);
  const live = await (await publicForm.GET(req("/api/public/form?id=ref-fmkk-sample"))).json();
  assert.equal(live.form.version, 1);
  assert.equal(live.form.questions.length, sample.questions.length);

  const changed = structuredClone(sample);
  changed.title.en = "REF-FMKK listener survey (v2)";
  assert.equal((await (await forms.POST(req("/api/forms", { definition: changed }, admin))).json()).version, 2);
  assert.equal((await (await publicForm.GET(req("/api/public/form?id=ref-fmkk-sample"))).json()).form.version, 1, "the live form stays on version 1");
  const got = await (await getForm.GET(req("/api/forms/get?id=ref-fmkk-sample&version=2", undefined, admin))).json();
  assert.ok(JSON.stringify(got).includes("(v2)"));

  const list = await (await forms.GET(req("/api/forms", undefined, admin))).json();
  assert.deepEqual([list.forms[0].latest, list.forms[0].published], [2, 1]);
});

test("publishing with warnings needs a second confirmation", async () => {
  const def = structuredClone(sample);
  def.id = "warn-form";
  def.languages = ["en", "sw"];
  assert.equal((await forms.POST(req("/api/forms", { definition: def }, admin))).status, 201);
  const first = await publish.POST(req("/api/forms/publish", { id: "warn-form", version: 1 }, admin));
  assert.equal(first.status, 409);
  assert.ok((await first.json()).warnings.length);
  assert.equal((await publish.POST(req("/api/forms/publish", { id: "warn-form", version: 1, override: true }, admin))).status, 200);
});

let token;
let enumId;
test("enumerator codes: shown once, sign a phone in, can be withdrawn", async () => {
  const issued = await enumerators.POST(req("/api/forms/enumerators", { form: "ref-fmkk-sample", name: "Amina" }, admin));
  assert.equal(issued.status, 201);
  const { code, id } = await issued.json();
  enumId = id;
  assert.match(code, /^[a-z2-9]{3}-[a-z2-9]{3}$/);
  const listed = await (await enumerators.GET(req("/api/forms/enumerators?form=ref-fmkk-sample", undefined, admin))).json();
  assert.ok(!JSON.stringify(listed).includes(code), "the code is never shown again");

  assert.equal((await enumLogin.POST(req("/api/public/enumerator", { form: "ref-fmkk-sample", code: "zzz-000" }))).status, 401);
  assert.equal((await enumLogin.POST(req("/api/public/enumerator", { form: "warn-form", code }))).status, 401, "a code only works for its own form");
  const ok = await enumLogin.POST(req("/api/public/enumerator", { form: "ref-fmkk-sample", code: " " + code.toUpperCase() + " " }));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.name, "Amina");
  token = { authorization: "Bearer " + body.token };
});

test("sending answers: needs the enumerator, is safe to resend, refuses bad answers", async () => {
  const one = { uid: uid(1), version: 1, lang: "en", started: new Date().toISOString(), finished: new Date().toISOString(), complete: true, answers: full, lat: 3.73456, lng: 34.86789 };
  assert.equal((await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [one] }))).status, 401);

  const sent = await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [one, { ...one, uid: uid(2), answers: { ...full, gender: "robot" } }] }, token));
  assert.equal(sent.status, 200);
  const r = await sent.json();
  assert.deepEqual(r.accepted, [uid(1)]);
  assert.equal(r.rejected[0].uid, uid(2));

  // Sending the same interview again (a phone that lost signal mid-send) doesn't make a duplicate.
  const again = await (await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [one] }, token))).json();
  assert.deepEqual(again.accepted, [uid(1)]);
  const c = await db();
  const rows = (await c.execute({ sql: "SELECT * FROM responses WHERE form_id = 'ref-fmkk-sample'", args: [] })).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].enumerator_id, enumId);
  assert.equal(Number(rows[0].lat), 3.735, "location rounded to about 100 m");
  assert.equal(Number(rows[0].complete), 1);
  assert.equal(Number(rows[0].is_test), 0);
});

test("consent 'no' stores no answers", async () => {
  const no = { uid: uid(3), version: 1, complete: false, answers: { consent: "no", gender: "male" } };
  assert.deepEqual((await (await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [no] }, token))).json()).accepted, [uid(3)]);
  const row = (await (await db()).execute({ sql: "SELECT answers, consent, complete FROM responses WHERE uid = ?", args: [uid(3)] })).rows[0];
  assert.deepEqual([row.answers, Number(row.consent), Number(row.complete)], ["{}", 0, 0]);
});

test("test answers need a team sign-in and are kept apart", async () => {
  const t = { uid: uid(4), version: 2, complete: true, answers: full };
  assert.equal((await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", test: true, responses: [t] }))).status, 401);
  assert.deepEqual((await (await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", test: true, responses: [t] }, admin))).json()).accepted, [uid(4)]);
  // Real answers can't be sent against the unpublished version 2.
  const real = await (await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [{ ...t, uid: uid(5) }] }, token))).json();
  assert.equal(real.rejected[0].reason, "Unknown form version.");
  const list = await (await forms.GET(req("/api/forms", undefined, admin))).json();
  assert.equal(list.forms.find((f) => f.id === "ref-fmkk-sample").responses, 2, "test answers are not counted");
});

test("a withdrawn code stops sending", async () => {
  await enumerators.POST(req("/api/forms/enumerators", { form: "ref-fmkk-sample", id: enumId, active: false }, admin));
  const res = await submit.POST(req("/api/public/submit", { form: "ref-fmkk-sample", responses: [{ uid: uid(6), version: 1, answers: full }] }, token));
  assert.equal(res.status, 403);
});

test("self-completed forms are limited per connection", async () => {
  const def = structuredClone(sample);
  def.id = "self-form";
  def.mode = "self";
  await forms.POST(req("/api/forms", { definition: def }, admin));
  await publish.POST(req("/api/forms/publish", { id: "self-form", version: 1, override: true }, admin));
  const fixed = { "x-forwarded-for": "192.0.2.77" };
  const batch = (from, n) => Array.from({ length: n }, (_, i) => ({ uid: uid(1000 + from + i), version: 1, answers: full }));
  const send = (list) => submit.POST(new Request(base + "/api/public/submit", { method: "POST", body: JSON.stringify({ form: "self-form", responses: list }), headers: { "content-type": "application/json", ...fixed } }));
  assert.equal((await send(batch(0, 200))).status, 200);
  assert.equal((await send(batch(200, 100))).status, 200, "many phones share one mobile-network address");
  assert.equal((await send(batch(300, 1))).status, 429);
  assert.equal((await enumerators.POST(req("/api/forms/enumerators", { form: "self-form", name: "X" }, admin))).status, 400, "no codes for self-completed forms");
});

test("deleting: drafts and unused forms can go, forms with real answers can't", async () => {
  const del = await import("../api/_routes/forms/delete.js");
  // A draft version on top of a live form can be discarded; the live version stays.
  const changed = structuredClone(sample);
  changed.title.en = "REF-FMKK v3 draft";
  const v = (await (await forms.POST(req("/api/forms", { definition: changed }, admin))).json()).version;
  assert.equal((await del.POST(req("/api/forms/delete", { id: "ref-fmkk-sample", version: 1 }, admin))).status, 409, "published versions stay");
  assert.equal((await del.POST(req("/api/forms/delete", { id: "ref-fmkk-sample", version: v }, admin))).status, 200);
  const list = await (await forms.GET(req("/api/forms", undefined, admin))).json();
  assert.equal(list.forms.find((f) => f.id === "ref-fmkk-sample").latest, v - 1);
  // A form with real answers can't be deleted.
  const blocked = await del.POST(req("/api/forms/delete", { id: "ref-fmkk-sample" }, admin));
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).error, /real answer/);
  // A never-used form can, with its codes; and it needs a sign-in.
  const d = structuredClone(sample); d.id = "throwaway";
  await forms.POST(req("/api/forms", { definition: d }, admin));
  await publish.POST(req("/api/forms/publish", { id: "throwaway", version: 1 }, admin));
  await enumerators.POST(req("/api/forms/enumerators", { form: "throwaway", name: "Test" }, admin));
  assert.equal((await del.POST(req("/api/forms/delete", { id: "throwaway" }))).status, 401);
  assert.equal((await del.POST(req("/api/forms/delete", { id: "throwaway" }, admin))).status, 200);
  assert.equal((await publicForm.GET(req("/api/public/form?id=throwaway"))).status, 404);
  const left = (await (await db()).execute("SELECT COUNT(*) AS n FROM enumerators WHERE form_id = 'throwaway'")).rows[0].n;
  assert.equal(Number(left), 0);
});

test("publishing settings: close now, close on a date, reopen, and delete a form with answers", async () => {
  const close = await import("../api/_routes/forms/close.js");
  const del = await import("../api/_routes/forms/delete.js");
  const list = async () => (await (await forms.GET(req("/api/forms", undefined, admin))).json()).forms.find((f) => f.id === "closing-form");
  const def = structuredClone(sample);
  def.id = "closing-form"; def.mode = "self";
  await forms.POST(req("/api/forms", { definition: def }, admin));
  // Not live yet: nothing to close.
  assert.equal((await close.POST(req("/api/forms/close", { id: "closing-form" }, admin))).status, 409);
  await publish.POST(req("/api/forms/publish", { id: "closing-form", version: 1, override: true }, admin));
  const send = (n, started) => submit.POST(req("/api/public/submit", { form: "closing-form", responses: [{ uid: uid(5000 + n), version: 1, started, finished: started, answers: full }] }));
  const before = new Date(Date.now() - 3600e3).toISOString();
  assert.deepEqual((await (await send(1, before)).json()).rejected, []);

  // Close now: the link says so, codes stop, only interviews started before the close are accepted.
  assert.equal((await close.POST(req("/api/forms/close", { id: "closing-form" }, admin))).status, 200);
  const shut = await publicForm.GET(req("/api/public/form?id=closing-form"));
  assert.equal(shut.status, 410);
  assert.match((await shut.json()).error, /closed/);
  assert.equal((await enumLogin.POST(req("/api/public/enumerator", { form: "closing-form", code: "abc-123" }))).status, 410);
  assert.deepEqual((await (await send(2, before)).json()).rejected, [], "started before it closed: accepted");
  const late = await (await send(3, new Date(Date.now() + 1000).toISOString())).json();
  assert.match(late.rejected[0].reason, /closed before/);
  assert.equal((await list()).status, "closed");
  // Publishing a new version doesn't reopen it by accident.
  await forms.POST(req("/api/forms", { definition: { ...def, title: { en: "Closing v2" } } }, admin));
  await publish.POST(req("/api/forms/publish", { id: "closing-form", version: 2, override: true }, admin));
  assert.equal((await list()).status, "closed");

  // Reopen.
  assert.equal((await close.POST(req("/api/forms/close", { id: "closing-form", open: true }, admin))).status, 200);
  assert.equal((await publicForm.GET(req("/api/public/form?id=closing-form"))).status, 200);

  // Close on a date: must be in the future; phones are told when; it counts as closed once the time passes.
  assert.equal((await close.POST(req("/api/forms/close", { id: "closing-form", closesAt: before }, admin))).status, 400);
  const at = new Date(Date.now() + 86400e3).toISOString();
  assert.equal((await close.POST(req("/api/forms/close", { id: "closing-form", closesAt: at }, admin))).status, 200);
  assert.equal((await list()).closesAt, at);
  assert.equal((await (await publicForm.GET(req("/api/public/form?id=closing-form"))).json()).closesAt, at);
  const c = await db();
  await c.execute({ sql: "UPDATE forms SET closes_at = ? WHERE id = 'closing-form'", args: [new Date(Date.now() - 1000).toISOString()] });
  assert.equal((await publicForm.GET(req("/api/public/form?id=closing-form"))).status, 410, "past its closing time: closed with nobody around");
  assert.equal((await list()).status, "closed");

  // Delete with real answers: not while live, only with the link name typed, and everything derived goes too.
  await close.POST(req("/api/forms/close", { id: "closing-form", open: true }, admin));
  assert.equal((await list()).closesAt, null, "reopening clears the schedule");
  assert.equal((await del.POST(req("/api/forms/delete", { id: "closing-form", confirm: "closing-form" }, admin))).status, 409, "live: close it first");
  await close.POST(req("/api/forms/close", { id: "closing-form" }, admin));
  assert.equal((await del.POST(req("/api/forms/delete", { id: "closing-form" }, admin))).status, 400, "needs the typed link name");
  await c.execute({ sql: "INSERT INTO ai_cache (key, kind, result, form_id) VALUES ('k-closing', 'themes', '{}', 'closing-form')" });
  assert.equal((await del.POST(req("/api/forms/delete", { id: "closing-form", confirm: "closing-form" }, admin))).status, 200);
  for (const [t, col] of [["responses", "form_id"], ["form_versions", "form_id"], ["enumerators", "form_id"], ["search_index", "form_id"], ["ai_cache", "form_id"], ["forms", "id"]]) {
    assert.equal(Number((await c.execute({ sql: `SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = 'closing-form'` })).rows[0].n), 0, t);
  }
});
