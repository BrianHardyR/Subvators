// Step 2 tests: form checks, drafts and publishing, enumerator codes, sending answers from phones.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cookieOf, errorOf, get, post, reply, sampleForm, useTestDatabase } from "./helpers.js";
import { db, one, all } from "../api/_lib/db.js";
import { checkDefinition, cleanAnswers } from "../api/_lib/forms.js";
import type { FormDefinition, Question } from "../shared/form.js";
import type { EnumeratorIssued, FormDetail, FormProblems, FormSaved, FormSummary, FormsList } from "../shared/api/forms.js";
import type { EnumeratorSignedIn, PublicFormClosed, PublicFormReply, Submitted } from "../shared/api/public.js";

const BREAKGLASS = "vercel-breakglass-value-0002";
useTestDatabase("forms", { BREAKGLASS_PASSWORD: BREAKGLASS });

const sample = sampleForm();
const question = (def: FormDefinition, id: string): Question => { const q = def.questions.find((x) => x.id === id); assert.ok(q, id); return q; };
const firstOption = (q: Question, skip?: string): string => { const o = (q.options ?? []).find((x) => x.id !== skip); assert.ok(o, q.id); return o.id; };
const uid = (n: number): string => "test-uid-" + String(n).padStart(6, "0");
const full = { consent: "yes", gender: "female", age: "o_25_32", place: firstOption(question(sample, "place")), status: firstOption(question(sample, "status")), q1: firstOption(question(sample, "q1"), "never") };
const formsList = async (): Promise<FormSummary[]> => (await reply<FormsList>(await get("forms", admin))).forms;
const formNamed = async (id: string): Promise<FormSummary> => { const f = (await formsList()).find((x) => x.id === id); assert.ok(f, id); return f; };
const count = async (sql: string, args: (string | number)[] = []): Promise<number> => Number((await one<{ n: number }>(await db(), sql, args))?.n);

let admin = "";
test("setup: sign in as the team", async () => {
  const first = await post("auth/login", { email: "breakglass", password: BREAKGLASS });
  const changed = await post("auth/password", { current: BREAKGLASS, next: "a long new admin passphrase" }, cookieOf(first));
  assert.equal(changed.status, 200);
  admin = cookieOf(changed);
});

test("the REF-FMKK sample passes every check", () => {
  assert.deepEqual(checkDefinition(sample), { errors: [], warnings: [] });
});

test("form checks catch real mistakes", () => {
  const bad = structuredClone(sample);
  const second = bad.questions[1], fourth = bad.questions[3];
  assert.ok(second?.options && fourth);
  second.options.push({ id: "female", label: { en: "Again" } });
  fourth.showIf = { q15: "yes" }; // refers to a later question
  bad.languages = ["en", "sw"];
  const { errors, warnings } = checkDefinition(bad);
  assert.ok(errors.some((e) => /female/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /q15/.test(e)), errors.join("\n"));
  assert.ok(warnings.length > 0, "missing Kiswahili text should warn");
});

test("a form can make any of its questions a respondent detail", () => {
  const def = structuredClone(sample);
  const q = def.questions.find((x) => x.type === "one" && !x.role);
  assert.ok(q);
  q.role = q.id; // its own detail, beside the built-in gender, age, place and status
  assert.deepEqual(checkDefinition(def).errors, []);
  q.role = "Not A Name!";
  assert.ok(checkDefinition(def).errors.some((e) => /respondent detail/.test(e)));
});

test("answers are cleaned against the form", () => {
  assert.ok(cleanAnswers(sample, { ...full, gender: "robot" }).error);
  const { clean } = cleanAnswers(sample, { ...full, q6b: "hidden question" });
  assert.equal(clean?.q6b, undefined, "answers to questions that were not shown are dropped");
});

test("ratings can use their own range, and answers must fall inside it", () => {
  const form = (q: Partial<Question>): FormDefinition => ({ id: "rating-test", mode: "self", languages: ["en", "sw"], title: { en: "R", sw: "R" }, questions: [{ id: "r", type: "score", text: { en: "Rate it", sw: "Kadiria" }, ...q }] });
  // Older forms with no range mean 0 to 10.
  assert.deepEqual(checkDefinition(form({})).errors, []);
  assert.equal(cleanAnswers(form({}), { r: 10 }).clean?.r, 10);
  assert.ok(cleanAnswers(form({}), { r: 11 }).error);
  // 1 to 5 with words at the ends (missing translation is a warning, not an error).
  const five = form({ min: 1, max: 5, lowLabel: { en: "Very poor" }, highLabel: { en: "Excellent", sw: "Bora" } });
  const c = checkDefinition(five);
  assert.deepEqual(c.errors, []);
  assert.ok(c.warnings.some((w) => /lowest number has no sw/.test(w)));
  assert.equal(cleanAnswers(five, { r: 5 }).clean?.r, 5);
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
  assert.equal((await get("forms")).status, 401);
  assert.equal((await post("forms", { definition: sample })).status, 401);
});

test("a draft is private until published, then a change becomes a new version", async () => {
  const saved = await post("forms", { definition: sample }, admin);
  assert.equal(saved.status, 201);
  assert.equal((await reply<FormSaved>(saved)).version, 1);
  // Saving again edits the same draft.
  assert.equal((await reply<FormSaved>(await post("forms", { definition: sample }, admin))).version, 1);

  assert.equal((await get("public/form?id=ref-fmkk-sample")).status, 404);
  assert.equal((await get("public/form?id=ref-fmkk-sample&preview=1")).status, 401);
  assert.equal((await get("public/form?id=ref-fmkk-sample&preview=1", admin)).status, 200);

  const pub = await post("forms/publish", { id: "ref-fmkk-sample", version: 1 }, admin);
  assert.equal(pub.status, 200);
  const live = await reply<PublicFormReply>(await get("public/form?id=ref-fmkk-sample"));
  assert.equal(live.form.version, 1);
  assert.equal(live.form.questions.length, sample.questions.length);

  const changed = structuredClone(sample);
  changed.title.en = "REF-FMKK listener survey (v2)";
  assert.equal((await reply<FormSaved>(await post("forms", { definition: changed }, admin))).version, 2);
  assert.equal((await reply<PublicFormReply>(await get("public/form?id=ref-fmkk-sample"))).form.version, 1, "the live form stays on version 1");
  const got = await reply<FormDetail>(await get("forms/get?id=ref-fmkk-sample&version=2", admin));
  assert.ok(JSON.stringify(got).includes("(v2)"));

  const [first] = await formsList();
  assert.deepEqual([first?.latest, first?.published], [2, 1]);
});

test("publishing with warnings needs a second confirmation", async () => {
  const def = structuredClone(sample);
  def.id = "warn-form";
  def.languages = ["en", "sw"];
  assert.equal((await post("forms", { definition: def }, admin)).status, 201);
  const first = await post("forms/publish", { id: "warn-form", version: 1 }, admin);
  assert.equal(first.status, 409);
  assert.ok((await reply<FormProblems>(first)).warnings?.length);
  assert.equal((await post("forms/publish", { id: "warn-form", version: 1, override: true }, admin)).status, 200);
});

let token: Record<string, string> = {};
let enumId: string | null = null;
test("enumerator codes: shown once, sign a phone in, can be withdrawn", async () => {
  const issued = await post("forms/enumerators", { form: "ref-fmkk-sample", name: "Amina" }, admin);
  assert.equal(issued.status, 201);
  const { code, id } = await reply<EnumeratorIssued>(issued);
  enumId = id;
  assert.match(code, /^[a-z2-9]{3}-[a-z2-9]{3}$/);
  const listed: unknown = await (await get("forms/enumerators?form=ref-fmkk-sample", admin)).json();
  assert.ok(!JSON.stringify(listed).includes(code), "the code is never shown again");

  assert.equal((await post("public/enumerator", { form: "ref-fmkk-sample", code: "zzz-000" })).status, 401);
  assert.equal((await post("public/enumerator", { form: "warn-form", code })).status, 401, "a code only works for its own form");
  const ok = await post("public/enumerator", { form: "ref-fmkk-sample", code: " " + code.toUpperCase() + " " });
  assert.equal(ok.status, 200);
  const body = await reply<EnumeratorSignedIn>(ok);
  assert.equal(body.name, "Amina");
  token = { authorization: "Bearer " + body.token };
});

test("sending answers: needs the enumerator, is safe to resend, refuses bad answers", async () => {
  const one = { uid: uid(1), version: 1, lang: "en", started: new Date().toISOString(), finished: new Date().toISOString(), complete: true, answers: full, lat: 3.73456, lng: 34.86789 };
  assert.equal((await post("public/submit", { form: "ref-fmkk-sample", responses: [one] })).status, 401);

  const sent = await post("public/submit", { form: "ref-fmkk-sample", responses: [one, { ...one, uid: uid(2), answers: { ...full, gender: "robot" } }] }, "", token);
  assert.equal(sent.status, 200);
  const r = await reply<Submitted>(sent);
  assert.deepEqual(r.accepted, [uid(1)]);
  assert.equal(r.rejected[0]?.uid, uid(2));

  // Sending the same interview again (a phone that lost signal mid-send) doesn't make a duplicate.
  const again = await reply<Submitted>(await post("public/submit", { form: "ref-fmkk-sample", responses: [one] }, "", token));
  assert.deepEqual(again.accepted, [uid(1)]);
  const c = await db();
  const rows = await all<{ enumerator_id: string | null; lat: number; complete: number; is_test: number }>(c, "SELECT enumerator_id, lat, complete, is_test FROM responses WHERE form_id = 'ref-fmkk-sample'");
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.ok(row);
  assert.equal(row.enumerator_id, enumId);
  assert.equal(Number(row.lat), 3.735, "location rounded to about 100 m");
  assert.equal(Number(row.complete), 1);
  assert.equal(Number(row.is_test), 0);
});

test("consent 'no' stores only that consent was declined: no answers, location or times", async () => {
  const no = { uid: uid(3), version: 1, complete: true, started: "2026-12-01T10:00:00.000Z", finished: "2026-12-01T10:01:00.000Z", lat: 3.7351, lng: 34.8612, answers: { consent: "no", gender: "male" } };
  const network = { "x-vercel-ip-country": "KE", "x-vercel-ip-country-region": "30", "x-vercel-ip-city": "Kakuma" };
  assert.deepEqual((await reply<Submitted>(await post("public/submit", { form: "ref-fmkk-sample", responses: [no] }, "", { ...token, ...network }))).accepted, [uid(3)]);
  type Row = Record<"answers" | "consent" | "complete" | "lat" | "lng" | "geo_source" | "country" | "region" | "city" | "started_at" | "finished_at" | "enumerator_id" | "filled_by" | "received_at", string | number | null>;
  const row = await one<Row>(await db(), "SELECT * FROM responses WHERE uid = ?", [uid(3)]);
  assert.ok(row);
  assert.deepEqual([row.answers, Number(row.consent), Number(row.complete)], ["{}", 0, 0]);
  assert.deepEqual([row.lat, row.lng, row.geo_source, row.country, row.region, row.city, row.started_at, row.finished_at], [null, null, null, null, null, null, null, null]);
  // What counting refusals needs is kept: who asked, and when it arrived.
  assert.ok(row.enumerator_id, "the enumerator, for refusals per enumerator");
  assert.equal(row.filled_by, "enumerator");
  assert.match(String(row.received_at), /^\d{4}-/);
});

test("test answers need a team sign-in and are kept apart", async () => {
  const t = { uid: uid(4), version: 2, complete: true, answers: full };
  assert.equal((await post("public/submit", { form: "ref-fmkk-sample", test: true, responses: [t] })).status, 401);
  assert.deepEqual((await reply<Submitted>(await post("public/submit", { form: "ref-fmkk-sample", test: true, responses: [t] }, admin))).accepted, [uid(4)]);
  // Real answers can't be sent against the unpublished version 2.
  const real = await reply<Submitted>(await post("public/submit", { form: "ref-fmkk-sample", responses: [{ ...t, uid: uid(5) }] }, "", token));
  assert.equal(real.rejected[0]?.reason, "Unknown form version.");
  assert.equal((await formNamed("ref-fmkk-sample")).responses, 2, "test answers are not counted");
});

test("a withdrawn code stops sending", async () => {
  await post("forms/enumerators", { form: "ref-fmkk-sample", id: enumId, active: false }, admin);
  const res = await post("public/submit", { form: "ref-fmkk-sample", responses: [{ uid: uid(6), version: 1, answers: full }] }, "", token);
  assert.equal(res.status, 403);
});

test("self-completed forms are limited per connection", async () => {
  const def = structuredClone(sample);
  def.id = "self-form";
  def.mode = "self";
  await post("forms", { definition: def }, admin);
  await post("forms/publish", { id: "self-form", version: 1, override: true }, admin);
  const fixed = { "x-forwarded-for": "192.0.2.77" };
  const batch = (from: number, n: number): unknown[] => Array.from({ length: n }, (_, i) => ({ uid: uid(1000 + from + i), version: 1, answers: full }));
  const send = (list: unknown[]): Promise<Response> => post("public/submit", { form: "self-form", responses: list }, "", fixed);
  assert.equal((await send(batch(0, 200))).status, 200);
  assert.equal((await send(batch(200, 100))).status, 200, "many phones share one mobile-network address");
  assert.equal((await send(batch(300, 1))).status, 429);
  assert.equal((await post("forms/enumerators", { form: "self-form", name: "X" }, admin)).status, 400, "no codes for self-completed forms");
});

test("deleting: drafts and unused forms can go, forms with real answers can't", async () => {
  // A draft version on top of a live form can be discarded; the live version stays.
  const changed = structuredClone(sample);
  changed.title.en = "REF-FMKK v3 draft";
  const v = (await reply<FormSaved>(await post("forms", { definition: changed }, admin))).version;
  assert.equal((await post("forms/delete", { id: "ref-fmkk-sample", version: 1 }, admin)).status, 409, "published versions stay");
  assert.equal((await post("forms/delete", { id: "ref-fmkk-sample", version: v }, admin)).status, 200);
  assert.equal((await formNamed("ref-fmkk-sample")).latest, v - 1);
  // A form with real answers can't be deleted.
  const blocked = await post("forms/delete", { id: "ref-fmkk-sample" }, admin);
  assert.equal(blocked.status, 409);
  assert.match(await errorOf(blocked), /real answer/);
  // A never-used form can, with its codes; and it needs a sign-in.
  const d = structuredClone(sample); d.id = "throwaway";
  await post("forms", { definition: d }, admin);
  await post("forms/publish", { id: "throwaway", version: 1 }, admin);
  await post("forms/enumerators", { form: "throwaway", name: "Test" }, admin);
  assert.equal((await post("forms/delete", { id: "throwaway" })).status, 401);
  assert.equal((await post("forms/delete", { id: "throwaway" }, admin)).status, 200);
  assert.equal((await get("public/form?id=throwaway")).status, 404);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enumerators WHERE form_id = 'throwaway'"), 0);
});

test("publishing settings: close now, close on a date, reopen, and delete a form with answers", async () => {
  const list = (): Promise<FormSummary> => formNamed("closing-form");
  const def = structuredClone(sample);
  def.id = "closing-form"; def.mode = "self";
  await post("forms", { definition: def }, admin);
  // Not live yet: nothing to close.
  assert.equal((await post("forms/close", { id: "closing-form" }, admin)).status, 409);
  await post("forms/publish", { id: "closing-form", version: 1, override: true }, admin);
  const send = (n: number, started: string): Promise<Response> => post("public/submit", { form: "closing-form", responses: [{ uid: uid(5000 + n), version: 1, started, finished: started, answers: full }] });
  const before = new Date(Date.now() - 3600e3).toISOString();
  assert.deepEqual((await reply<Submitted>(await send(1, before))).rejected, []);

  // Close now: the link says so, codes stop, only interviews started before the close are accepted.
  assert.equal((await post("forms/close", { id: "closing-form" }, admin)).status, 200);
  const shut = await get("public/form?id=closing-form");
  assert.equal(shut.status, 410);
  // It says only that it has closed: not the form's title or who fills it in.
  assert.deepEqual(await reply<PublicFormClosed>(shut), { error: "This survey has closed. Thank you for your interest.", closed: true });
  assert.equal((await post("public/enumerator", { form: "closing-form", code: "abc-123" })).status, 410);
  assert.deepEqual((await reply<Submitted>(await send(2, before))).rejected, [], "started before it closed: accepted");
  const late = await reply<Submitted>(await send(3, new Date(Date.now() + 1000).toISOString()));
  assert.match(late.rejected[0]?.reason ?? "", /closed before/);
  // A day after closing, respondents' phones can't send any more, whatever "started" they claim.
  const cc = await db();
  const closedAt = (await cc.execute("SELECT closed_at FROM forms WHERE id = 'closing-form'")).rows[0]?.closed_at;
  await cc.execute({ sql: "UPDATE forms SET closed_at = ? WHERE id = 'closing-form'", args: [new Date(Date.now() - 25 * 3600e3).toISOString()] });
  const stale = await send(4, new Date(Date.now() - 26 * 3600e3).toISOString());
  assert.equal(stale.status, 410, "more than a day after closing: refused");
  await cc.execute({ sql: "UPDATE forms SET closed_at = ? WHERE id = 'closing-form'", args: [closedAt ?? null] });
  assert.equal((await list()).status, "closed");
  // Publishing a new version doesn't reopen it by accident.
  await post("forms", { definition: { ...def, title: { en: "Closing v2" } } }, admin);
  await post("forms/publish", { id: "closing-form", version: 2, override: true }, admin);
  assert.equal((await list()).status, "closed");

  // Reopen.
  assert.equal((await post("forms/close", { id: "closing-form", open: true }, admin)).status, 200);
  assert.equal((await get("public/form?id=closing-form")).status, 200);

  // Close on a date: must be in the future; phones are told when; it counts as closed once the time passes.
  assert.equal((await post("forms/close", { id: "closing-form", closesAt: before }, admin)).status, 400);
  const at = new Date(Date.now() + 86400e3).toISOString();
  assert.equal((await post("forms/close", { id: "closing-form", closesAt: at }, admin)).status, 200);
  assert.equal((await list()).closesAt, at);
  assert.equal((await reply<PublicFormReply>(await get("public/form?id=closing-form"))).closesAt, at);
  const c = await db();
  await c.execute({ sql: "UPDATE forms SET closes_at = ? WHERE id = 'closing-form'", args: [new Date(Date.now() - 1000).toISOString()] });
  assert.equal((await get("public/form?id=closing-form")).status, 410, "past its closing time: closed with nobody around");
  assert.equal((await list()).status, "closed");

  // Delete with real answers: not while live, only with the link name typed, and everything derived goes too.
  await post("forms/close", { id: "closing-form", open: true }, admin);
  assert.equal((await list()).closesAt, null, "reopening clears the schedule");
  assert.equal((await post("forms/delete", { id: "closing-form", confirm: "closing-form" }, admin)).status, 409, "live: close it first");
  await post("forms/close", { id: "closing-form" }, admin);
  assert.equal((await post("forms/delete", { id: "closing-form" }, admin)).status, 400, "needs the typed link name");
  await c.execute({ sql: "INSERT INTO ai_cache (key, kind, result, form_id) VALUES ('k-closing', 'themes', '{}', 'closing-form')" });
  assert.equal((await post("forms/delete", { id: "closing-form", confirm: "closing-form" }, admin)).status, 200);
  for (const [t, col] of [["responses", "form_id"], ["form_versions", "form_id"], ["enumerators", "form_id"], ["search_index", "form_id"], ["ai_cache", "form_id"], ["forms", "id"]]) {
    assert.equal(await count(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = 'closing-form'`), 0, t);
  }
});
