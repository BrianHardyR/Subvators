// Tracked links and forms for both respondents and enumerators: each answer records the link it came
// through, who filled it in, and roughly where it was sent from (the phone's location, else the network's town).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sv-links-"));
process.env.DATABASE_FILE = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
process.env.BREAKGLASS_PASSWORD = "vercel-breakglass-value-0013";
delete process.env.TURSO_DATABASE_URL;

const { db, resetForTests } = await import("../api/_lib/db.js");
const { POST, GET } = await import("../api/router.js");
const { checkDefinition } = await import("../api/_lib/forms.js");
const { networkPlace } = await import("../api/_lib/place.js");
await import("../s/privacy-notice.js");
after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const both = { ...sample, id: "radio-both", mode: "both" };
const inter = { ...sample, id: "radio-inter", mode: "interviewer" };
const base = "https://subvators.test";
let admin = "", ip = 1;
const req = (path, body, headers = {}) => new Request(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${ip++}`, ...headers } });
const post = (path, body, cookie = admin, headers = {}) => POST(req(path, body, { cookie, ...headers }));
const get = (path, cookie = admin) => GET(new Request(`${base}/api/${path}`, { headers: { cookie } }));
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
const answers = { consent: "yes" };
const one = (uid, extra = {}) => ({ uid, version: 1, lang: "en", started: new Date().toISOString(), finished: new Date().toISOString(), complete: false, answers, ...extra });
const row = async (uid) => (await (await db()).execute({ sql: "SELECT * FROM responses WHERE uid = ?", args: [uid] })).rows[0];

test("setup: forms for both and for enumerators only", async () => {
  admin = cookieOf(await post("auth/login", { email: "breakglass", password: process.env.BREAKGLASS_PASSWORD }, ""));
  admin = cookieOf(await post("auth/password", { current: process.env.BREAKGLASS_PASSWORD, next: "a long new admin passphrase" }));
  for (const def of [both, inter]) {
    assert.ok((await post("forms", { definition: def })).ok);
    assert.equal((await post("forms/publish", { id: def.id, version: 1 })).status, 200);
  }
  assert.ok(sample.questions.some((q) => q.id === "consent"));
});

test("“both” is a mode of its own, stored without changing the forms table's modes", async () => {
  assert.deepEqual(checkDefinition({ ...sample, mode: "both" }).errors, []);
  assert.match(checkDefinition({ ...sample, mode: "anyone" }).errors.join(), /"interviewer", "self" or "both"/);
  const list = (await (await get("forms")).json()).forms;
  assert.equal(list.find((f) => f.id === "radio-both").mode, "both");
  assert.equal(list.find((f) => f.id === "radio-inter").mode, "interviewer");
  const stored = (await (await db()).execute("SELECT mode, self_link FROM forms WHERE id = 'radio-both'")).rows[0];
  assert.deepEqual([stored.mode, Number(stored.self_link)], ["interviewer", 1]);
  assert.equal((await (await get("public/form?id=radio-both", "")).json()).form.mode, "both");
});

let wa = "", radio = "";
test("tracked links: made by the team for forms respondents fill in, never for enumerator-only forms", async () => {
  assert.equal((await post("forms/links", { form: "radio-both", name: "WhatsApp" }, "")).status, 401);
  assert.equal((await post("forms/links", { form: "radio-inter", name: "WhatsApp" })).status, 400);
  assert.equal((await post("forms/links", { form: "radio-both", name: "   " })).status, 400);
  wa = (await (await post("forms/links", { form: "radio-both", name: "WhatsApp:  Bidibidi leaders" })).json()).link.id;
  radio = (await (await post("forms/links", { form: "radio-both", name: "Radio" })).json()).link.id;
  assert.match(wa, /^[a-z2-9]{5}$/);
  assert.equal((await post("forms/links", { form: "radio-both", name: "radio" })).status, 409, "names are unique on a form");
  assert.equal((await post("forms/links", { form: "radio-both", id: radio, name: "whatsapp: bidibidi leaders" })).status, 409);
  assert.notEqual(wa, radio);
  const d = await (await get("forms/links?form=radio-both")).json();
  assert.deepEqual(d.links.map((l) => l.name), ["WhatsApp: Bidibidi leaders", "Radio"]);
  assert.deepEqual(d.main, { opens: 0, answers: 0 });
});

test("opens are counted per link without storing anything about the phone", async () => {
  for (const link of [wa, wa, radio, null, "nosuchlink"]) assert.equal((await post("public/open", { form: "radio-both", link }, "")).status, 200);
  assert.equal((await post("public/open", { form: "no-such-form" }, "")).status, 404);
  const d = await (await get("forms/links?form=radio-both")).json();
  assert.deepEqual(d.links.map((l) => l.opens), [2, 1]);
  assert.equal(d.main.opens, 2, "the main link and an unknown code both count as the main link");
});

test("a respondent's answer records its link, and the phone's location rounded, else the network's town", async () => {
  const net = { "x-vercel-ip-country": "UG", "x-vercel-ip-country-region": "N", "x-vercel-ip-city": "Yumbe" };
  let r = await post("public/submit", { form: "radio-both", responses: [one("resp-device-1", { link: wa, by: "respondent", lat: 3.4651234, lng: 31.2498765 })] }, "", net);
  assert.deepEqual((await r.json()).accepted, ["resp-device-1"]);
  let x = await row("resp-device-1");
  assert.deepEqual([x.link_id, x.filled_by, x.geo_source, Number(x.lat), Number(x.lng), x.country, x.region, x.city], [wa, "respondent", "device", 3.465, 31.25, "UG", "N", "Yumbe"]);

  r = await post("public/submit", { form: "radio-both", responses: [one("resp-network-1", { link: radio })] }, "", { ...net, "x-vercel-ip-city": "S%C3%A3o%20Tom%C3%A9" });
  x = await row("resp-network-1");
  assert.deepEqual([x.link_id, x.geo_source, x.lat, x.city], [radio, "network", null, "São Tomé"]);

  await post("public/submit", { form: "radio-both", responses: [one("resp-nowhere-1", { link: "zzzzzz", lat: 999, lng: 5 })] }, "");
  x = await row("resp-nowhere-1");
  assert.deepEqual([x.link_id, x.geo_source, x.lat, x.country], [null, null, null, null], "unknown link and impossible coordinates are dropped; no headers locally");
});

test("a stopped link still works, but its new answers count under the main link", async () => {
  assert.equal((await post("forms/links", { form: "radio-both", id: radio, active: false })).status, 200);
  await post("public/submit", { form: "radio-both", responses: [one("resp-stopped-1", { link: radio })] }, "");
  assert.equal((await row("resp-stopped-1")).link_id, null);
  const d = await (await get("forms/links?form=radio-both")).json();
  assert.deepEqual(d.links.map((l) => [l.active, l.answers]), [[true, 1], [false, 1]]);
  assert.equal(d.main.answers, 2);
  assert.equal((await post("forms/links", { form: "radio-both", id: radio, name: "Radio FM" })).status, 200);
});

test("on a form for both, a phone signed in with a code sends enumerator interviews; a bad code is refused", async () => {
  const code = (await (await post("forms/enumerators", { form: "radio-both", name: "Amina" })).json()).code;
  assert.ok(code, "enumerator codes work on forms for both");
  const token = (await (await post("public/enumerator", { form: "radio-both", code }, "")).json()).token;
  const sent = await post("public/submit", { form: "radio-both", responses: [one("enum-one-1", { link: wa, lat: 3.1, lng: 31.1 })] }, "", { authorization: "Bearer " + token });
  assert.equal(sent.status, 200, await sent.clone().text());
  const x = await row("enum-one-1");
  assert.deepEqual([x.filled_by, x.link_id, x.geo_source, x.enumerator_id != null], ["enumerator", null, "device", true], "enumerators are counted by code, not by link");
  assert.equal((await post("public/submit", { form: "radio-both", responses: [one("enum-bad")] }, "", { authorization: "Bearer not-a-token" })).status, 401);
  assert.equal((await post("public/submit", { form: "radio-inter", responses: [one("inter-none")] }, "")).status, 401, "enumerator-only forms still need the code");
});

test("Insights gets the link name, who filled it in and the place for every answer", async () => {
  const d = await (await get("insights/data?form=radio-both")).json();
  const by = Object.fromEntries(d.responses.map((r) => [r.uid, r]));
  assert.equal(by["resp-device-1"].l, "WhatsApp: Bidibidi leaders");
  assert.equal(by["resp-network-1"].l, "Radio FM", "renaming a link renames it everywhere");
  assert.equal(by["resp-stopped-1"].l, null);
  assert.equal(by["enum-one-1"].by, "enumerator");
  assert.equal(by["enum-one-1"].e, "Amina");
  assert.deepEqual(by["resp-device-1"].place, { country: "UG", region: "N", city: "Yumbe" });
  assert.equal(by["resp-network-1"].geo, "network");
  assert.deepEqual(d.links, ["WhatsApp: Bidibidi leaders", "Radio FM"]);
  assert.equal(d.form.mode, "both");
});

test("network places keep only country, region and town, cleaned", () => {
  const h = (o) => new Request(base, { headers: o });
  assert.deepEqual(networkPlace(h({})), { country: null, region: null, city: null });
  assert.deepEqual(networkPlace(h({ "x-vercel-ip-country": "ug", "x-vercel-ip-city": "<b>Arua</b>" })), { country: null, region: null, city: "bArua/b" });
  assert.equal(networkPlace(h({ "x-vercel-ip-city": "x".repeat(200) })).city.length, 80);
});

test("the privacy notice says links and rough location are noted", () => {
  const n = globalThis.SVPrivacyNotice({ controller: "A", contact: "b", retentionMonths: 24 }, "en");
  assert.match(n.paragraphs[1], /which link you used and roughly where .* your phone's location if you allow it/);
  assert.match(globalThis.SVPrivacyNotice({ controller: "A", contact: "b" }, "sw").paragraphs[1], /kiungo ulichotumia/);
});

test("deleting a form removes its links", async () => {
  const c = await db();
  await post("forms/close", { id: "radio-both" });
  const r = await post("forms/delete", { id: "radio-both", confirm: "radio-both" });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(Number((await c.execute("SELECT COUNT(*) AS n FROM share_links WHERE form_id = 'radio-both'")).rows[0].n), 0);
});
