// Enumerators as people: one code for every form they're assigned to; older form-only codes keep working
// until moved onto the team list. Personal share links for team members and enumerators.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-field-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0014";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
const { hashCode } = await import("../api/_lib/auth.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const base = "https://subvators.test";
let admin = "", ip = 1;
const post = (path, body, cookie = admin, headers = {}) => POST(new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `192.0.2.${ip++}`, cookie, ...headers } }));
const get = (path, cookie = admin) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const signIn = async (form, code) => post("public/enumerator", { form, code }, "");
const send = (form, uid, token, extra = {}) => post("public/submit", { form, responses: [{ uid, version: 1, lang: "en", started: new Date().toISOString(), answers: { consent: "yes" }, ...extra }] }, "", token ? { authorization: "Bearer " + token } : {});
const FORMS = { a: "field-a", b: "field-b", c: "field-c", self: "field-self" };

test("setup: three enumerator forms and a self-completed one", async () => {
  admin = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }, ""));
  admin = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  for (const [id, mode] of [[FORMS.a, "interviewer"], [FORMS.b, "both"], [FORMS.c, "interviewer"], [FORMS.self, "self"]]) {
    assert.ok((await post("forms", { definition: { ...sample, id, mode } })).ok);
    assert.equal((await post("forms/publish", { id, version: 1 })).status, 200);
  }
});

let amina = "", code = "";
test("one person, one code, on every form they're assigned to", async () => {
  assert.equal((await post("enumerators", { name: "Amina" }, "")).status, 401);
  assert.equal((await post("enumerators", { name: "  " })).status, 400);
  const r = await (await post("enumerators", { name: "Amina  Achieng", forms: [FORMS.a, FORMS.b, FORMS.self, "nope"] })).json();
  amina = r.person.id; code = r.code;
  assert.match(code, /^[a-z2-9]{3}-[a-z2-9]{3}$/);
  const list = await (await get("enumerators")).json();
  const p = list.people.find((x) => x.id === amina);
  assert.equal(p.name, "Amina Achieng");
  assert.deepEqual(p.forms.map((f) => f.id).sort(), [FORMS.a, FORMS.b], "self-completed forms can't be assigned");
  assert.deepEqual(list.forms.map((f) => f.id).sort(), [FORMS.a, FORMS.b, FORMS.c]);
  assert.equal((await signIn(FORMS.a, code)).status, 200);
  assert.equal((await signIn(FORMS.b, code)).status, 200);
  assert.equal((await signIn(FORMS.c, code)).status, 401, "not assigned to form c");
  assert.equal((await post("enumerators", { id: amina, assign: FORMS.c })).status, 200);
  const t = (await (await signIn(FORMS.c, code)).json()).token;
  assert.equal((await send(FORMS.c, "field-c-answer-1", t)).status, 200);
  assert.equal((await (await get("insights/data?form=" + FORMS.c)).json()).responses[0].e, "Amina Achieng");
});

test("the form page assigns people from the list, or adds someone new to it", async () => {
  const before = await (await get("forms/enumerators?form=" + FORMS.c)).json();
  assert.deepEqual(before.enumerators.map((e) => e.name), ["Amina Achieng"]);
  const added = await (await post("forms/enumerators", { form: FORMS.c, name: "Brian" })).json();
  assert.ok(added.code && added.person);
  assert.equal((await signIn(FORMS.c, added.code)).status, 200);
  const onA = await (await get("forms/enumerators?form=" + FORMS.a)).json();
  assert.deepEqual(onA.others.map((p) => p.name), ["Brian"], "people not yet on this form can be assigned");
  assert.equal((await post("forms/enumerators", { form: FORMS.a, person: added.person })).status, 200);
  assert.equal((await signIn(FORMS.a, added.code)).status, 200, "Brian's one code now works on form a too");
  assert.equal((await post("forms/enumerators", { form: FORMS.self, person: added.person })).status, 400);
});

test("removing from one form, withdrawing everywhere, and a new code", async () => {
  const t = (await (await signIn(FORMS.a, code)).json()).token;
  assert.equal((await post("enumerators", { id: amina, unassign: FORMS.a })).status, 200);
  assert.equal((await signIn(FORMS.a, code)).status, 401);
  assert.equal((await send(FORMS.a, "field-a-after-unassign", t)).status, 403, "a phone already signed in stops sending too");
  assert.equal((await post("enumerators", { id: amina, assign: FORMS.a })).status, 200, "assigning again restores the same assignment");
  assert.equal((await send(FORMS.a, "field-a-after-restore", t)).status, 200);

  assert.equal((await post("enumerators", { id: amina, active: false })).status, 200);
  assert.equal((await signIn(FORMS.b, code)).status, 401);
  assert.equal((await send(FORMS.a, "field-a-withdrawn", t)).status, 403);
  await post("enumerators", { id: amina, active: true });

  const fresh = await (await post("enumerators", { id: amina, newCode: true })).json();
  assert.notEqual(fresh.code, code);
  assert.equal((await signIn(FORMS.b, code)).status, 401, "the old code stops working");
  assert.equal((await signIn(FORMS.b, fresh.code)).status, 200);
  code = fresh.code;

  assert.equal((await post("enumerators", { id: amina, name: "Amina A." })).status, 200);
  assert.equal((await (await get("insights/data?form=" + FORMS.c)).json()).responses[0].e, "Amina A.", "renaming follows into results");
});

test("older form-only codes keep working, and move onto the list with one new code", async () => {
  const c = await db();
  for (const [id, form] of [["old-row-a", FORMS.a], ["old-row-c", FORMS.c]]) {
    await c.execute({ sql: "INSERT INTO enumerators (id, form_id, name, code_hash) VALUES (?, ?, 'Grace', ?)", args: [id, form, await hashCode("gr4-ce" + form.slice(-1))] });
  }
  assert.equal((await signIn(FORMS.a, "gr4-cea")).status, 200);
  const list = await (await get("enumerators")).json();
  assert.deepEqual(list.older.map((o) => o.form).sort(), [FORMS.a, FORMS.c]);
  const r = await (await post("enumerators", { adopt: "old-row-a" })).json();
  assert.equal(r.forms, 2);
  assert.equal((await signIn(FORMS.a, "gr4-cea")).status, 401, "older codes stop working once moved");
  assert.equal((await signIn(FORMS.a, r.code)).status, 200);
  assert.equal((await signIn(FORMS.c, r.code)).status, 200);
  assert.equal((await (await get("enumerators")).json()).older.length, 0);
  assert.equal((await post("enumerators", { adopt: "old-row-a" })).status, 404);
});

test("team members get their own link per form, made once and named after them", async () => {
  const r1 = await (await post("forms/links", { form: FORMS.b, mine: true })).json();
  const r2 = await (await post("forms/links", { form: FORMS.b, mine: true })).json();
  assert.equal(r1.link.id, r2.link.id);
  assert.match(r1.link.name, /^Shared by /);
  assert.equal((await post("forms/links", { form: FORMS.a, mine: true })).status, 400, "enumerator-only forms have no respondent link");
  await post("forms/links", { form: FORMS.b, id: r1.link.id, active: false });
  assert.equal((await (await post("forms/links", { form: FORMS.b, mine: true })).json()).link.id, r1.link.id);
  const d = await (await get("forms/links?form=" + FORMS.b)).json();
  assert.deepEqual(d.links.map((l) => [l.personal, l.active]), [["member", true]], "asking again restarts your stopped link");
});

test("enumerators get their own link on forms for both; respondents' answers through it count as theirs", async () => {
  const t = (await (await signIn(FORMS.b, code)).json()).token;
  assert.equal((await post("public/share-link", { form: FORMS.b }, "")).status, 401);
  const s1 = await (await post("public/share-link", { form: FORMS.b }, "", { authorization: "Bearer " + t })).json();
  const s2 = await (await post("public/share-link", { form: FORMS.b }, "", { authorization: "Bearer " + t })).json();
  assert.equal(s1.code, s2.code);
  assert.equal(s1.name, "Shared by Amina A.");
  const ta = (await (await signIn(FORMS.a, code)).json()).token;
  assert.equal((await post("public/share-link", { form: FORMS.a }, "", { authorization: "Bearer " + ta })).status, 400);

  assert.equal((await send(FORMS.b, "field-b-respondent-1", null, { link: s1.code })).status, 200);
  const d = await (await get("insights/data?form=" + FORMS.b)).json();
  const r = d.responses.find((x) => x.uid === "field-b-respondent-1");
  assert.deepEqual([r.l, r.by, r.e], ["Shared by Amina A.", "respondent", null]);

  await post("enumerators", { id: amina, name: "Amina Achieng" });
  const links = await (await get("forms/links?form=" + FORMS.b)).json();
  assert.ok(links.links.some((l) => l.name === "Shared by Amina Achieng" && l.personal === "enumerator" && l.answers === 1), "renaming renames their link");
});

test("the backup lists the team without codes", async () => {
  const b = await (await get("team/backup?download=1")).json();
  assert.ok(b.tables.enumerator_people.length >= 3);
  assert.ok(!("code_hash" in b.tables.enumerator_people[0]));
});

test("the QR library is vendored with its licence and loaded where links are shared", () => {
  assert.match(readFileSync("vendor/qrcode-generator.LICENSE", "utf8"), /MIT License[\s\S]*Kazuhiko Arase/);
  assert.match(readFileSync("vendor/qrcode-generator.js", "utf8"), /var qrcode = function\(\)/);
  for (const page of ["s/index.html", "studio/index.html"]) {
    const html = readFileSync(page, "utf8");
    assert.ok(html.indexOf("/vendor/qrcode-generator.js") > 0 && html.indexOf("/vendor/qrcode-generator.js") < html.indexOf("/s/share.js"), page);
  }
  assert.match(readFileSync("s/sw.js", "utf8"), /"\/vendor\/qrcode-generator\.js"/, "phones keep it for offline use");
});
