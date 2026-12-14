// Enumerators as people: one code for every form they're assigned to; older form-only codes keep working
// until moved onto the team list. Personal share links for team members and enumerators.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useTestDatabase, post as rawPost, get as rawGet, reply, signInAdmin, sampleForm } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { codeId, hashCode } from "../api/_lib/auth.js";
import type { Mode } from "../shared/form.js";
import type { EnumeratorSignedIn, EnumeratorLink } from "../shared/api/public.js";
import type { FieldTeam, PersonAdded, CodeReplaced } from "../shared/api/team.js";
import type { EnumeratorIssued, FormEnumerators, FormLinks, MyLink } from "../shared/api/forms.js";
import type { InsightsData } from "../shared/api/insights.js";
import type { Backup } from "../shared/api/team-members.js";

const BREAKGLASS = "vercel-breakglass-value-0014";
useTestDatabase("field", { BREAKGLASS_PASSWORD: BREAKGLASS });

const sample = sampleForm();
let admin = "";
const post = (path: string, body: unknown, cookie = admin, headers: Record<string, string> = {}): Promise<Response> => rawPost(path, body, cookie, headers);
const get = (path: string, cookie = admin): Promise<Response> => rawGet(path, cookie);
const bearer = (token: string): Record<string, string> => ({ authorization: "Bearer " + token });
const signIn = (form: string, code: string): Promise<Response> => post("public/enumerator", { form, code }, "");
const tokenFor = async (form: string, code: string): Promise<string> => (await reply<EnumeratorSignedIn>(await signIn(form, code))).token;
const send = (form: string, uid: string, token: string | null, extra: Record<string, unknown> = {}): Promise<Response> =>
  post("public/submit", { form, responses: [{ uid, version: 1, lang: "en", started: new Date().toISOString(), answers: { consent: "yes" }, ...extra }] }, "", token ? bearer(token) : {});
const insights = async (form: string): Promise<InsightsData> => reply<InsightsData>(await get("insights/data?form=" + form));
/** The value, failing the test when it's missing. */
function found<T>(value: T | null | undefined, what: string): T {
  assert.ok(value != null, what + " is missing");
  return value;
}
const FORMS = { a: "field-a", b: "field-b", c: "field-c", self: "field-self" };

test("setup: three enumerator forms and a self-completed one", async () => {
  admin = await signInAdmin(BREAKGLASS);
  const forms: [string, Mode][] = [[FORMS.a, "interviewer"], [FORMS.b, "both"], [FORMS.c, "interviewer"], [FORMS.self, "self"]];
  for (const [id, mode] of forms) {
    assert.ok((await post("forms", { definition: { ...sample, id, mode } })).ok);
    assert.equal((await post("forms/publish", { id, version: 1 })).status, 200);
  }
});

let amina = "", code = "";
test("one person, one code, on every form they're assigned to", async () => {
  assert.equal((await post("enumerators", { name: "Amina" }, "")).status, 401);
  assert.equal((await post("enumerators", { name: "  " })).status, 400);
  const r = await reply<PersonAdded>(await post("enumerators", { name: "Amina  Achieng", forms: [FORMS.a, FORMS.b, FORMS.self, "nope"] }));
  amina = r.person.id; code = r.code;
  assert.match(code, /^[a-z2-9]{3}-[a-z2-9]{3}$/);
  const list = await reply<FieldTeam>(await get("enumerators"));
  const p = found(list.people.find((x) => x.id === amina), "Amina");
  assert.equal(p.name, "Amina Achieng");
  assert.deepEqual(p.forms.map((f) => f.id).sort(), [FORMS.a, FORMS.b], "self-completed forms can't be assigned");
  assert.deepEqual(list.forms.map((f) => f.id).sort(), [FORMS.a, FORMS.b, FORMS.c]);
  assert.equal((await signIn(FORMS.a, code)).status, 200);
  assert.equal((await signIn(FORMS.b, code)).status, 200);
  assert.equal((await signIn(FORMS.c, code)).status, 401, "not assigned to form c");
  assert.equal((await post("enumerators", { id: amina, assign: FORMS.c })).status, 200);
  const t = await tokenFor(FORMS.c, code);
  assert.equal((await send(FORMS.c, "field-c-answer-1", t)).status, 200);
  assert.equal((await insights(FORMS.c)).responses[0]?.e, "Amina Achieng");
});

test("the form page assigns people from the list, or adds someone new to it", async () => {
  const before = await reply<FormEnumerators>(await get("forms/enumerators?form=" + FORMS.c));
  assert.deepEqual(before.enumerators.map((e) => e.name), ["Amina Achieng"]);
  const added = await reply<EnumeratorIssued>(await post("forms/enumerators", { form: FORMS.c, name: "Brian" }));
  assert.ok(added.code && added.person);
  assert.equal((await signIn(FORMS.c, added.code)).status, 200);
  const onA = await reply<FormEnumerators>(await get("forms/enumerators?form=" + FORMS.a));
  assert.deepEqual(onA.others.map((p) => p.name), ["Brian"], "people not yet on this form can be assigned");
  assert.equal((await post("forms/enumerators", { form: FORMS.a, person: added.person })).status, 200);
  assert.equal((await signIn(FORMS.a, added.code)).status, 200, "Brian's one code now works on form a too");
  assert.equal((await post("forms/enumerators", { form: FORMS.self, person: added.person })).status, 400);
});

test("removing from one form, withdrawing everywhere, and a new code", async () => {
  const t = await tokenFor(FORMS.a, code);
  assert.equal((await post("enumerators", { id: amina, unassign: FORMS.a })).status, 200);
  assert.equal((await signIn(FORMS.a, code)).status, 401);
  assert.equal((await send(FORMS.a, "field-a-after-unassign", t)).status, 403, "a phone already signed in stops sending too");
  assert.equal((await post("enumerators", { id: amina, assign: FORMS.a })).status, 200, "assigning again restores the same assignment");
  assert.equal((await send(FORMS.a, "field-a-after-restore", t)).status, 200);

  assert.equal((await post("enumerators", { id: amina, active: false })).status, 200);
  assert.equal((await signIn(FORMS.b, code)).status, 401);
  assert.equal((await send(FORMS.a, "field-a-withdrawn", t)).status, 403);
  await post("enumerators", { id: amina, active: true });

  const fresh = await reply<CodeReplaced>(await post("enumerators", { id: amina, newCode: true }));
  assert.notEqual(fresh.code, code);
  assert.equal((await signIn(FORMS.b, code)).status, 401, "the old code stops working");
  assert.equal((await signIn(FORMS.b, fresh.code)).status, 200);
  const replaced = await send(FORMS.a, "field-a-old-code", t);
  assert.equal(replaced.status, 401, "a phone still holding the old code is signed out (a lost phone stops working)");
  code = fresh.code;
  assert.equal((await send(FORMS.a, "field-a-new-code", await tokenFor(FORMS.a, code))).status, 200);
  // Tokens from before codes were fingerprinted are refused: the enumerator signs in again.
  const { signToken } = await import("../api/_lib/auth.js");
  const c = await db();
  const row = await c.execute({ sql: "SELECT id FROM enumerators WHERE form_id = ? AND person_id = ?", args: [FORMS.a, amina] });
  assert.equal((await send(FORMS.a, "field-a-old-token", signToken({ kind: "enumerator", e: String(row.rows[0]?.id), f: FORMS.a }))).status, 401);

  assert.equal((await post("enumerators", { id: amina, name: "Amina A." })).status, 200);
  assert.equal((await insights(FORMS.c)).responses[0]?.e, "Amina A.", "renaming follows into results");
});

test("older form-only codes keep working, and move onto the list with one new code", async () => {
  const c = await db();
  const older: [string, string][] = [["old-row-a", FORMS.a], ["old-row-c", FORMS.c]];
  for (const [id, form] of older) {
    await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash) VALUES (?, ?, 'Grace', ?)", args: [id, form, await hashCode("gr4-ce" + form.slice(-1))] });
  }
  const olderToken = await tokenFor(FORMS.a, "gr4-cea");
  assert.equal((await send(FORMS.a, "field-a-older-code", olderToken)).status, 200);
  const list = await reply<FieldTeam>(await get("enumerators"));
  assert.deepEqual(list.older.map((o) => o.form).sort(), [FORMS.a, FORMS.c]);
  const r = await reply<PersonAdded>(await post("enumerators", { adopt: "old-row-a" }));
  assert.equal(r.forms, 2);
  assert.equal((await signIn(FORMS.a, "gr4-cea")).status, 401, "older codes stop working once moved");
  assert.equal((await send(FORMS.a, "field-a-older-moved", olderToken)).status, 401, "and phones signed in with them sign in again");
  assert.equal((await signIn(FORMS.a, r.code)).status, 200);
  assert.equal((await signIn(FORMS.c, r.code)).status, 200);
  assert.equal((await reply<FieldTeam>(await get("enumerators"))).older.length, 0);
  assert.equal((await post("enumerators", { adopt: "old-row-a" })).status, 404);
});

test("team members get their own link per form, made once and named after them", async () => {
  const r1 = await reply<MyLink>(await post("forms/links", { form: FORMS.b, mine: true }));
  const r2 = await reply<MyLink>(await post("forms/links", { form: FORMS.b, mine: true }));
  assert.equal(r1.link.id, r2.link.id);
  assert.match(r1.link.name, /^Shared by /);
  assert.equal((await post("forms/links", { form: FORMS.a, mine: true })).status, 400, "enumerator-only forms have no respondent link");
  await post("forms/links", { form: FORMS.b, id: r1.link.id, active: false });
  assert.equal((await reply<MyLink>(await post("forms/links", { form: FORMS.b, mine: true }))).link.id, r1.link.id);
  const d = await reply<FormLinks>(await get("forms/links?form=" + FORMS.b));
  assert.deepEqual(d.links.map((l) => [l.personal, l.active]), [["member", true]], "asking again restarts your stopped link");
});

test("enumerators get their own link on forms for both; respondents' answers through it count as theirs", async () => {
  const t = await tokenFor(FORMS.b, code);
  assert.equal((await post("public/share-link", { form: FORMS.b }, "")).status, 401);
  const s1 = await reply<EnumeratorLink>(await post("public/share-link", { form: FORMS.b }, "", bearer(t)));
  const s2 = await reply<EnumeratorLink>(await post("public/share-link", { form: FORMS.b }, "", bearer(t)));
  assert.equal(s1.code, s2.code);
  assert.equal(s1.name, "Shared by Amina A.");
  const ta = await tokenFor(FORMS.a, code);
  assert.equal((await post("public/share-link", { form: FORMS.a }, "", bearer(ta))).status, 400);

  assert.equal((await send(FORMS.b, "field-b-respondent-1", null, { link: s1.code })).status, 200);
  const d = await insights(FORMS.b);
  const r = found(d.responses.find((x) => x.uid === "field-b-respondent-1"), "the answer");
  assert.deepEqual([r.l, r.by, r.e], ["Shared by Amina A.", "respondent", null]);

  await post("enumerators", { id: amina, name: "Amina Achieng" });
  const links = await reply<FormLinks>(await get("forms/links?form=" + FORMS.b));
  assert.ok(links.links.some((l) => l.name === "Shared by Amina Achieng" && l.personal === "enumerator" && l.answers === 1), "renaming renames their link");
});

test("the backup lists the team without codes", async () => {
  const b = await reply<Backup>(await get("team/backup?download=1"));
  const people = found(b.tables.enumerator_people, "the team table");
  assert.ok(people.length >= 3);
  assert.ok(!("code_hash" in found(people[0], "a person")));
});

test("QR codes come from one share module, used by Studio and the phone form", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { devDependencies: Record<string, string> };
  assert.equal(pkg.devDependencies["qrcode-generator"], "1.4.4", "pinned: 2.x ships without its code");
  assert.match(readFileSync("app/lib/share.ts", "utf8"), /from "qrcode-generator"/);
  assert.match(readFileSync("app/s/screens/Home.vue", "utf8"), /from "@\/lib\/share\.js"/, "the phone form uses the same module");
  assert.match(readFileSync("app/s/sw.ts", "utf8"), /addAll\(SHELL\)/, "phones keep every file the page loads (listed by app/build.ts) for offline use");
});

test("a closed form still takes an enumerator's interview started before the close, even days later", async () => {
  const t = await tokenFor(FORMS.c, code);
  assert.equal((await post("forms/close", { id: FORMS.c })).status, 200);
  const c = await db();
  await c.execute({ sql: "UPDATE forms SET closed_at = ? WHERE id = ?", args: [new Date(Date.now() - 3 * 86400e3).toISOString(), FORMS.c] });
  const r = await send(FORMS.c, "field-c-late-upload", t, { started: new Date(Date.now() - 4 * 86400e3).toISOString() });
  assert.equal(r.status, 200);
  assert.equal((await reply<{ accepted: string[] }>(r)).accepted[0], "field-c-late-upload");
});

test("a code is found by its keyed id: only the matching row is checked with scrypt", async () => {
  const c = await db();
  const idOf = async (person: string): Promise<string | null> => (await one<{ code_id: string | null }>(c, "SELECT code_id FROM enumerator_people WHERE id = ?", [person]))?.code_id ?? null;
  // New and replaced codes are stored with their id.
  const r = await reply<PersonAdded>(await post("enumerators", { name: "Baraka", forms: [FORMS.a] }));
  assert.equal(await idOf(r.person.id), codeId(r.code));
  assert.equal(await idOf(amina), codeId(code), "the id follows a replaced code");
  // A row whose current id doesn't match the code typed is never tried: give Baraka someone else's id and his
  // own code no longer signs in, though his hash still matches it.
  await c.execute({ sql: "UPDATE enumerator_people SET code_id = ? WHERE id = ?", args: [codeId("zzz-zzz"), r.person.id] });
  assert.equal((await signIn(FORMS.a, r.code)).status, 401);
  // Codes made before ids were kept (none stored), or under an earlier SESSION_SECRET (another key's tag),
  // are found the old way once, and their id is stored for next time.
  for (const old of [null, "deadbeef." + "x".repeat(43)]) {
    await c.execute({ sql: "UPDATE enumerator_people SET code_id = ? WHERE id = ?", args: [old, r.person.id] });
    assert.equal((await signIn(FORMS.a, r.code)).status, 200);
    assert.equal(await idOf(r.person.id), codeId(r.code));
  }
  // Older form-only codes get theirs on the assignment row.
  await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash) VALUES ('old-row-z', ?, 'Zawadi', ?)", args: [FORMS.a, await hashCode("za-wad1")] });
  assert.equal((await signIn(FORMS.a, "za-wad1")).status, 200);
  assert.equal((await one<{ code_id: string }>(c, "SELECT code_id FROM enumerators WHERE id = 'old-row-z'"))?.code_id, codeId("za-wad1"));
  assert.equal((await signIn(FORMS.a, "za-wad1")).status, 200, "and are found directly from then on");
});

test("wrong codes are limited per address and per form; phones already signed in keep sending", async () => {
  const from = (ip: string, form: string, c: string): Promise<Response> => post("public/enumerator", { form, code: c }, "", { "x-forwarded-for": ip });
  for (let i = 0; i < 40; i++) assert.equal((await from("192.0.2." + i, FORMS.b, "zzz-00" + (i % 10))).status, 401);
  assert.equal((await from("198.51.100.7", FORMS.b, code)).status, 200, "a field team's own slips never reach the form's limit");
  let last: Response | undefined;
  for (let i = 0; i < 11; i++) last = await from("203.0.113.9", FORMS.b, "zzz-11" + i);
  assert.equal(last?.status, 429, "one address guessing again and again is stopped");
  // An IPv6 phone can't step past its limit by changing the end of its address.
  for (let i = 0; i < 11; i++) last = await from(`2001:db8:5:6::${i + 1}`, FORMS.self, "zzz-22" + i);
  assert.equal(last?.status, 429);
  // Guessing one form's codes from many addresses stops at 60 wrong codes in 15 minutes...
  const token = await tokenFor(FORMS.a, code);
  for (let i = 0; i < 60; i++) await from("198.18.1." + i, FORMS.a, "zzz-33" + (i % 10));
  assert.equal((await from("198.18.2.1", FORMS.a, code)).status, 429, "new sign-ins on that form wait");
  assert.equal((await send(FORMS.a, "field-a-after-form-limit", token)).status, 200, "phones already signed in keep sending");
  assert.equal((await from("198.18.2.2", FORMS.b, code)).status, 200, "other forms are not affected");
  assert.equal((await from("198.51.100.8", "no-such-form", "abc-123")).status, 401);
});
