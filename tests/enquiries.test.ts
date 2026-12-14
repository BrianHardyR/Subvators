// The website's contact form and the enquiries it brings into Studio: sending with and without JavaScript,
// spam protection (trap field, token age, rate limits, links), the form following its settings, the
// enquiries routes and their scopes, stages and first reply, notes, owner, delete, CSV, retention, backup,
// and enquiries staying out of search and Insights.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { useTestDatabase, post, get, getRequest, reply, errorOf, cookieOf, signInAdmin, sampleForm, BASE } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { GET, POST } from "../api/router.js";
import { GET as search } from "../api/search.js";
import { formToken } from "../api/_lib/auth.js";
import { applyRetention } from "../api/_lib/privacy.js";
import { renderHome } from "../api/_lib/website.js";
import { SENDS_PER_DAY, SENDS_PER_HOUR } from "../api/_routes/public/contact.js";
import { DEFAULT_CONTACT_FORM, DEFAULT_WEB_SETTINGS, homeTemplateFile, type ContactFormSettings, type WebSettings } from "../shared/web-settings.js";
import { checkEnquiry } from "../shared/enquiries.js";
import type { Scope } from "../shared/scopes.js";
import type { MemberAdded } from "../shared/api/team-members.js";
import type { Backup, BackupSummary } from "../shared/api/team-members.js";
import type { HomeReply } from "../shared/api/home.js";
import type { ContactRefused, EnquiriesDashboard, EnquiriesList, EnquiryReply, EnquiryUpdated } from "../shared/api/enquiries.js";

const BREAKGLASS = "vercel-breakglass-value-0417";
useTestDatabase("enquiries", { BREAKGLASS_PASSWORD: BREAKGLASS, SEARCH_FAKE: "1" });

// The built homepage, as app/build.ts leaves it (here: the source page), for the refused-post page.
const OUT = `sv-enq-${process.pid}`;
const source = readFileSync("app/index.html", "utf8");
const templateFile = join(process.cwd(), homeTemplateFile(OUT));
const previousOut = process.env.SV_OUT;
process.env.SV_OUT = OUT;
mkdirSync(dirname(templateFile), { recursive: true });
writeFileSync(templateFile, source);
after(() => {
  rmSync(dirname(templateFile), { recursive: true, force: true });
  if (previousOut === undefined) delete process.env.SV_OUT; else process.env.SV_OUT = previousOut;
});

const EMAIL = "partners@example.org";
let admin = "", member = "";
let ip = 1;
const nextIp = (): string => `198.51.100.${(ip++ % 250) + 1}`;
/** A token for a page made `ago` ms before now. */
const token = (ago = 10_000): string => formToken(Date.now() - ago);
const good = (extra: Record<string, string> = {}): Record<string, string> => ({
  name: "Amina Otieno", organisation: "Kakuma Youth Voices", email: "amina@example.org", phone: "+254 700 000 001",
  type: "partner", message: "We'd like to talk about a partnership in Kakuma.", consent: "yes", t: token(), website: "", ...extra,
});
/** The website's script: a form post asking for JSON. */
const sendJson = (fields: Record<string, string>, headers: Record<string, string> = {}): Promise<Response> =>
  POST(new Request(`${BASE}/api/public/contact`, { method: "POST", body: new URLSearchParams(fields), headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": nextIp(), origin: BASE, ...headers } }));
/** A browser without JavaScript: a plain form post. */
const sendForm = (fields: Record<string, string>, headers: Record<string, string> = {}): Promise<Response> =>
  POST(new Request(`${BASE}/api/public/contact`, { method: "POST", body: new URLSearchParams(fields), headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": nextIp(), origin: BASE, ...headers } }));
const homepage = async (query = ""): Promise<string> => (await GET(new Request(`${BASE}/api/router?__path=website/page${query}`))).text();
const count = async (sql: string, args: string[] = []): Promise<number> => Number((await one<{ n: number }>(await db(), sql, args))?.n ?? 0);
const saveForm = async (change: Partial<ContactFormSettings>): Promise<void> => {
  const settings: WebSettings = { ...structuredClone(DEFAULT_WEB_SETTINGS), contactForm: { ...structuredClone(DEFAULT_CONTACT_FORM), ...change } };
  const r = await post("website/settings", { settings }, admin);
  assert.equal(r.status, 200, await r.clone().text());
};
async function give(scopes: Scope[]): Promise<void> {
  const r = await post("team/update", { email: EMAIL, action: "scopes", scopes }, admin);
  assert.equal(r.status, 200, await r.clone().text());
}
const list = async (query = "", cookie = admin): Promise<EnquiriesList> => reply<EnquiriesList>(await get(`enquiries${query}`, cookie));
const latestId = async (): Promise<string> => String((await one<{ id: string }>(await db(), "SELECT id FROM enquiries ORDER BY created_at DESC, rowid DESC LIMIT 1"))?.id);

test("setup: an admin and a member", async () => {
  admin = await signInAdmin(BREAKGLASS);
  const temp = (await reply<MemberAdded>(await post("team", { name: "Partnerships Lead", email: EMAIL }, admin))).temporaryPassword;
  member = cookieOf(await post("auth/login", { email: EMAIL, password: temp }));
  member = cookieOf(await post("auth/password", { current: temp, next: "the short rains in lodwar" }, member));
  assert.ok(admin && member);
});

test("the homepage shows the form by default, with a fresh token and a trap field", async () => {
  const html = await homepage();
  assert.match(html, /<form class="contact-form" method="post" action="\/api\/public\/contact"/);
  assert.match(html, /<input type="hidden" name="t" value="[0-9a-z]+\.[\w-]{22}">/);
  assert.match(html, /<input id="cf-website" name="website" type="text" tabindex="-1" autocomplete="off">/);
  for (const t of DEFAULT_CONTACT_FORM.types) assert.ok(html.includes(`<option value="${t.id}">${t.label}</option>`));
  // The website's script can ask for a token of its own.
  const t = await reply<{ token: string }>(await get("public/contact"));
  assert.match(t.token, /^[0-9a-z]+\./);
});

test("sending from the website's script: stored with where it came from, answered with JSON", async () => {
  const r = await sendJson(good({ page: "/", via: "Partner with us", ref: "www.linkedin.com", utm_source: "newsletter", utm_medium: "email", utm_campaign: "dec" }));
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await r.json(), { ok: true });
  const row = await one<Record<string, string>>(await db(), "SELECT * FROM enquiries WHERE name = 'Amina Otieno'");
  assert.ok(row);
  assert.equal(row.type_id, "partner");
  assert.equal(row.type_label, "Partner");
  assert.equal(row.stage, "new");
  assert.equal(row.via, "Partner with us");
  assert.equal(row.referrer, "www.linkedin.com");
  assert.equal(row.utm_source, "newsletter");
  assert.equal(row.utm_campaign, "dec");
  assert.ok(row.consent_at);
  assert.equal(row.read_at, null);
});

test("sending without JavaScript: a redirect to the thank-you, which the page shows (with nothing personal in it)", async () => {
  const r = await sendForm(good({ name: "Brian Kiptoo", email: "brian@example.org" }), { referer: `${BASE}/?utm_source=poster&utm_campaign=kakuma` });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/?sent=1#contact");
  const row = await one<Record<string, string>>(await db(), "SELECT * FROM enquiries WHERE name = 'Brian Kiptoo'");
  assert.equal(row?.utm_source, "poster", "the campaign is read from the page it was sent from");
  assert.equal(row?.source, "/");
  const thanks = await homepage("&sent=1");
  assert.match(thanks, /Message sent/);
  assert.ok(thanks.includes(DEFAULT_CONTACT_FORM.thanks));
  assert.ok(!thanks.includes("<form class=\"contact-form\""));
  assert.ok(!thanks.includes("Brian"));
});

test("a refused post without JavaScript gets the page again, uncached, with what was typed and what is wrong", async () => {
  const r = await sendForm(good({ name: "Chao <b>Li</b>", email: "not-an-email" }));
  assert.equal(r.status, 400);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const html = await r.text();
  assert.match(html, /<input id="cf-email" name="email" type="email"[^>]*value="not-an-email"[^>]*aria-invalid="true" aria-describedby="cf-email-error" autofocus>/);
  assert.match(html, /<p class="contact-error" id="cf-email-error">Enter an email address/);
  assert.ok(html.includes('value="Chao &lt;b&gt;Li&lt;/b&gt;"'), "what was typed is escaped");
  assert.match(html, /<input type="hidden" name="t" value="[0-9a-z]+\./, "a new token, so sending again works");
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE name LIKE 'Chao%'"), 0);
});

test("the trap field: answered as sent, nothing stored", async () => {
  const before = await count("SELECT COUNT(*) AS n FROM enquiries");
  const r = await sendJson(good({ name: "Spam Bot", website: "https://spam.example" }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  const f = await sendForm(good({ name: "Spam Bot", website: "x" }));
  assert.equal(f.status, 303);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries"), before);
});

test("a post from another site's page is refused, nothing stored", async () => {
  const before = await count("SELECT COUNT(*) AS n FROM enquiries");
  assert.equal((await sendForm(good(), { origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await sendJson(good(), { origin: "null" })).status, 403);
  assert.equal((await sendForm(good(), { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries"), before);
});

test("the token: too quick, too old, forged or missing is refused", async () => {
  const quick = await sendJson(good({ t: token(500) }));
  assert.equal(quick.status, 400);
  assert.match(await errorOf(quick), /very quick/);
  for (const t of [token(4 * 86_400_000), "", "abc.def", token().replace(/.$/, (ch) => (ch === "A" ? "B" : "A")), formToken(Date.now() + 3_600_000)]) {
    const r = await sendJson(good({ name: "Old Page", t }));
    assert.equal(r.status, 400, `token ${t}`);
    assert.equal((await reply<ContactRefused>(r)).token, true);
  }
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE name = 'Old Page'"), 0);
});

test("the questions follow the form's settings: shown, required, kinds, consent, lengths and links", async () => {
  const cf = structuredClone(DEFAULT_CONTACT_FORM);
  const problems = (input: Record<string, string>, form = cf): string[] => { const c = checkEnquiry(form, input); return c.ok ? [] : c.problems.map((p) => p.field); };
  assert.deepEqual(problems(good()), []);
  assert.deepEqual(problems(good({ name: "", email: "" })), ["name", "email"]);
  assert.deepEqual(problems(good({ consent: "" })), ["consent"]);
  assert.deepEqual(problems(good({ type: "" })), ["type"]);
  assert.deepEqual(problems(good({ type: "made-up" })), ["type"]);
  assert.deepEqual(problems(good({ organisation: "" })), [], "organisation is optional by default");
  assert.deepEqual(problems(good({ message: "x".repeat(5001) })), ["message"]);
  assert.deepEqual(problems(good({ message: "see https://a.org http://b.org www.c.org https://d.org" })), ["message"]);
  assert.deepEqual(problems(good({ message: "see https://a.org and www.b.org" })), []);
  // Hidden questions are neither asked nor stored; an optional question may be left out.
  const hidden = { ...cf, fields: { ...cf.fields, phone: { label: "Phone", shown: false, required: true }, type: { label: "Kind", shown: true, required: false }, organisation: { label: "Org", shown: true, required: true } } };
  const c = checkEnquiry(hidden, good({ phone: "+254 1", type: "" }));
  assert.ok(c.ok);
  assert.equal(c.enquiry.phone, "");
  assert.equal(c.enquiry.typeId, "");
  assert.deepEqual(problems(good({ organisation: "" }), hidden), ["organisation"]);

  // Through the server, with the settings saved in Studio.
  await saveForm({ fields: { ...cf.fields, phone: { label: "Phone", shown: false, required: false }, organisation: { label: "Organisation", shown: true, required: true } } });
  const refused = await sendJson(good({ organisation: "" }));
  assert.equal(refused.status, 400);
  assert.deepEqual((await reply<ContactRefused>(refused)).problems?.map((p) => p.field), ["organisation"]);
  assert.equal((await sendJson(good({ name: "Dee Phone", phone: "+254 799 999 999" }))).status, 200);
  assert.equal((await one<{ phone: string }>(await db(), "SELECT phone FROM enquiries WHERE name = 'Dee Phone'"))?.phone, "", "a hidden question isn't stored");
  const html = await homepage();
  assert.ok(!html.includes('id="cf-phone"'), "a hidden question isn't on the page");
  assert.match(html, /<input id="cf-organisation" name="organisation" type="text" autocomplete="organization" maxlength="150" required>/);
  await saveForm({});
});

test("renaming a kind keeps its id, so enquiries already sent keep their kind under the new name", async () => {
  await saveForm({ types: DEFAULT_CONTACT_FORM.types.map((t) => (t.id === "partner" ? { id: "partner", label: "Partnership" } : t)) });
  const l = await list();
  assert.ok(l.enquiries.filter((e) => e.typeId === "partner").every((e) => e.typeLabel === "Partnership"));
  assert.match(await homepage(), /<option value="partner">Partnership<\/option>/);
  // A kind removed from the form still shows on enquiries that carry it, and can still be filtered by.
  await saveForm({ types: DEFAULT_CONTACT_FORM.types.filter((t) => t.id !== "partner") });
  const after = await list("?type=partner");
  assert.ok(after.enquiries.length >= 1);
  assert.ok(after.types.some((t) => t.id === "partner"));
  await saveForm({});
});

test("configured words are escaped on the page", async () => {
  const sneaky = `<img src=x onerror="alert(1)"> & 'co'`;
  const cf: ContactFormSettings = { ...structuredClone(DEFAULT_CONTACT_FORM), heading: sneaky, intro: sneaky, consent: sneaky, thanks: sneaky, submitLabel: "<b>Go</b>",
    fields: { ...DEFAULT_CONTACT_FORM.fields, name: { label: sneaky.slice(0, 40), shown: true, required: true } }, types: [{ id: "x", label: "<script>" }] };
  await saveForm(cf);
  const html = await homepage();
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<script>\""));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;"));
  assert.ok(html.includes('<option value="x">&lt;script&gt;</option>'));
  assert.ok(html.includes('data-thanks="&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;"'));
  assert.ok(html.includes(">&lt;b&gt;Go&lt;/b&gt;</button>"));
  // Rendering never runs the page's own markers twice or leaves the block open.
  assert.equal((html.match(/<!-- web:contact-form -->/g) ?? []).length, 1);
  await saveForm({});
});

test("a form switched off isn't on the page, and refuses messages", async () => {
  await saveForm({ enabled: false });
  const html = await homepage();
  assert.ok(!html.includes('class="contact-form"'));
  assert.match(html, /<!-- web:contact-form -->\s*<!-- \/web:contact-form -->/);
  assert.match(html, /Start a conversation/, "the footer keeps its buttons and links");
  const r = await sendJson(good({ name: "Too Late" }));
  assert.equal(r.status, 403);
  assert.match(await errorOf(r), /closed/);
  const f = await sendForm(good({ name: "Too Late" }));
  assert.equal(f.status, 403);
  assert.match(await f.text(), /Message not sent/);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE name = 'Too Late'"), 0);
  await saveForm({});
  // The defaults: on.
  assert.equal(renderHome(source, DEFAULT_WEB_SETTINGS), source);
});

test("rate limits: per connection (an IPv6 /64 counts as one) and for everyone in a day", async () => {
  const v6 = (n: number): Record<string, string> => ({ "x-forwarded-for": `2001:db8:1:2::${n.toString(16)}` });
  for (let i = 0; i < SENDS_PER_HOUR; i++) assert.equal((await sendJson(good({ name: `Rate ${i}` }), v6(i + 1))).status, 200, `send ${i}`);
  const sixth = await sendJson(good({ name: "Rate 6" }), v6(99));
  assert.equal(sixth.status, 429, "another address in the same /64 is the same connection");
  assert.equal((await sendJson(good({ name: "Rate other" }), { "x-forwarded-for": "2001:db8:1:3::1" })).status, 200, "another /64 is not");
  // Everyone together: at most SENDS_PER_DAY a day.
  const c = await db();
  const have = await count("SELECT COUNT(*) AS n FROM enquiries");
  const stamp = new Date(Date.now() - 3600e3).toISOString();
  await c.batch(Array.from({ length: SENDS_PER_DAY - have }, (_, i) => ({
    sql: "INSERT INTO enquiries (id, created_at, name, email, consent_at) VALUES (?, ?, 'Bulk', 'bulk@example.org', ?)", args: [`bulk-${i}`, stamp, stamp],
  })), "write");
  const full = await sendJson(good({ name: "Over the day" }));
  assert.equal(full.status, 429);
  assert.match(await errorOf(full), /a lot of messages today/);
  await c.execute("DELETE FROM enquiries WHERE name = 'Bulk'");
});

test("every enquiries route needs its scope; working on them needs enquiries.manage", async () => {
  const id = await latestId();
  const reads: [string, () => Promise<Response>][] = [
    ["list", () => get("enquiries", member)],
    ["get", () => get(`enquiries/get?id=${id}`, member)],
    ["dashboard", () => get("enquiries/dashboard", member)],
  ];
  const writes: [string, () => Promise<Response>][] = [
    ["update", () => post("enquiries/update", { id, stage: "contacted" }, member)],
    ["note", () => post("enquiries/update", { id, note: "Hello" }, member)],
    ["delete", () => post("enquiries/delete", { id: "nope" }, member)],
    ["export", () => get("enquiries/export", member)],
  ];
  for (const [name, run] of [...reads, ...writes]) assert.equal((await run()).status, 403, `${name} with the member defaults`);
  assert.equal((await get("enquiries")).status, 401, "signed out");
  await give(["forms", "results", "enumerators", "website"]);
  for (const [name, run] of [...reads, ...writes]) assert.equal((await run()).status, 403, `${name} with every other scope`);
  assert.match(await errorOf(await get("enquiries", member)), /don't have access to Enquiries/);
  await give(["enquiries"]);
  for (const [name, run] of reads) assert.equal((await run()).status, 200, `${name} with enquiries`);
  for (const [name, run] of writes) assert.equal((await run()).status, 403, `${name} needs enquiries.manage`);
  assert.match(await errorOf(await post("enquiries/update", { id, stage: "won" }, member)), /Work on enquiries/);
  await give(["enquiries.manage"]);
  assert.equal((await post("enquiries/update", { id, note: "Called them." }, member)).status, 200);
  assert.equal((await get("enquiries/export", member)).status, 200);
  assert.equal((await post("enquiries/delete", { id: "nope" }, member)).status, 404);
});

test("the inbox: newest first, unread until opened, filters by stage, kind, owner and words", async () => {
  const l = await list();
  assert.ok(l.enquiries.length >= 3);
  const times = l.enquiries.map((e) => e.created);
  assert.deepEqual(times, [...times].sort().reverse());
  const amina = l.enquiries.find((e) => e.name === "Amina Otieno");
  assert.ok(amina?.unread);
  const opened = await reply<EnquiryReply>(await get(`enquiries/get?id=${amina.id}`, member));
  assert.equal(opened.enquiry.email, "amina@example.org");
  assert.equal(opened.enquiry.source.utmSource, "newsletter");
  assert.equal((await list()).enquiries.find((e) => e.id === amina.id)?.unread, false, "opening it marks it read for everyone");
  assert.equal((await list("?q=kakuma+youth")).enquiries.length, (await list()).enquiries.filter((e) => e.organisation === "Kakuma Youth Voices").length);
  assert.ok((await list("?q=amina")).enquiries.every((e) => e.name.includes("Amina")));
  assert.equal((await list("?stage=won")).enquiries.length, 0);
  assert.equal(l.counts.all, l.enquiries.length);
  assert.ok(l.owners.some((o) => o.email === EMAIL), "members who can see enquiries can own them");
  assert.equal((await get("enquiries/get?id=missing", admin)).status, 404);
});

test("stages, first reply, owner, follow-up and notes, with a history", async () => {
  const id = (await list("?q=amina")).enquiries[0]?.id ?? "";
  const send = async (body: Record<string, unknown>, cookie = member): Promise<EnquiryUpdated> => {
    const r = await post("enquiries/update", { id, ...body }, cookie);
    assert.equal(r.status, 200, await r.clone().text());
    return reply<EnquiryUpdated>(r);
  };
  assert.equal((await reply<EnquiryReply>(await get(`enquiries/get?id=${id}`, admin))).enquiry.firstReplyAt, null);
  let u = await send({ stage: "contacted" });
  assert.equal(u.enquiry.stage, "contacted");
  const first = u.enquiry.firstReplyAt;
  assert.ok(first, "moving to Contacted sets the first reply");
  u = await send({ stage: "in_conversation" });
  assert.equal(u.enquiry.firstReplyAt, first, "and it is kept from then on");
  u = await send({ owner: EMAIL, followUp: "2026-01-05", note: "Sent our partnership pack." });
  assert.equal(u.enquiry.owner, EMAIL);
  assert.equal(u.enquiry.ownerName, "Partnerships Lead");
  assert.equal(u.enquiry.followUp, "2026-01-05");
  const notes = u.notes.filter((n) => n.kind === "note");
  assert.equal(notes.at(-1)?.text, "Sent our partnership pack.");
  assert.equal(notes.at(-1)?.authorName, "Partnerships Lead");
  assert.deepEqual(u.notes.filter((n) => n.kind === "event").map((n) => n.text), [
    "Moved from New to Contacted", "Moved from Contacted to In conversation", "Given to Partnerships Lead", "Follow up on 5 Jan 2026"]);
  // An owner must be someone who can see enquiries; bad values are refused.
  assert.equal((await post("enquiries/update", { id, owner: "breakglass" }, admin)).status, 400);
  assert.equal((await post("enquiries/update", { id, owner: "nobody@example.org" }, admin)).status, 400);
  assert.equal((await post("enquiries/update", { id, stage: "maybe" }, admin)).status, 400);
  assert.equal((await post("enquiries/update", { id, followUp: "2026-02-30" }, admin)).status, 400);
  assert.equal((await post("enquiries/update", { id, note: "   " }, admin)).status, 400);
  assert.equal((await post("enquiries/update", { id, note: "x".repeat(4001) }, admin)).status, 400);
  // Home: the follow-up day has passed.
  const home = await reply<HomeReply>(await get("home", member));
  assert.ok(home.enquiries?.overdue.some((o) => o.id === id));
  assert.ok((home.enquiries?.fresh ?? 0) >= 1);
  await give(["forms"]);
  assert.equal((await reply<HomeReply>(await get("home", member))).enquiries, undefined, "nothing about enquiries without the scope");
  await give(["enquiries.manage"]);
  // Straight from New to In conversation also counts as the first reply.
  const other = (await list("?q=brian")).enquiries[0]?.id ?? "";
  const o = await reply<EnquiryUpdated>(await post("enquiries/update", { id: other, stage: "in_conversation" }, admin));
  assert.ok(o.enquiry.firstReplyAt);
  const w = await reply<EnquiryUpdated>(await post("enquiries/update", { id: other, stage: "won" }, admin));
  assert.equal(w.enquiry.stage, "won");
  assert.equal((await list("?owner=me", member)).enquiries.map((e) => e.id).join(), id);
  assert.ok((await list("?owner=none")).enquiries.every((e) => e.owner === null));
});

test("the dashboard counts by stage, kind, source and month, conversion and time to first reply", async () => {
  const d = await reply<EnquiriesDashboard>(await get("enquiries/dashboard", member));
  assert.equal(d.total, await count("SELECT COUNT(*) AS n FROM enquiries"));
  assert.equal(d.byStage.reduce((a, s) => a + s.value, 0), d.total);
  assert.equal(d.won, 1);
  assert.equal(d.conversion, 1);
  assert.equal(d.replied, 2);
  assert.ok(d.avgReplyHours !== null && d.avgReplyHours >= 0);
  assert.equal(d.byMonth.length, 12);
  assert.equal(d.byMonth.at(-1)?.value, d.total);
  assert.ok(d.bySource.some((s) => s.label === "newsletter"));
  assert.ok(d.bySource.some((s) => s.label === "poster"));
  assert.ok(d.byType.some((t) => t.key === "partner"));
  assert.ok(d.overdue >= 1);
});

test("the CSV export has every enquiry, with formulas made harmless", async () => {
  assert.equal((await sendJson(good({ name: "=HYPERLINK(\"http://evil\")", organisation: "+cmd", message: "@SUM(A1)" }))).status, 200);
  const r = await get("enquiries/export", admin);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(r.headers.get("content-disposition") ?? "", /attachment; filename="enquiries-\d{4}-\d{2}-\d{2}\.csv"/);
  const bytes = new Uint8Array(await r.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "a byte-order mark, so Excel reads it as UTF-8");
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith("Received,Name,Organisation,Email"));
  assert.ok(text.includes(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(text.includes(",'+cmd,"));
  assert.ok(text.includes("'@SUM(A1)"));
  assert.ok(!/(^|,)=HYPERLINK/m.test(text));
  assert.equal(text.trim().split("\r\n").length, 1 + (await count("SELECT COUNT(*) AS n FROM enquiries")));
});

test("deleting an enquiry removes its notes and history too", async () => {
  const id = (await list("?q=hyperlink")).enquiries[0]?.id ?? "";
  await post("enquiries/update", { id, note: "Looks like spam." }, admin);
  assert.ok(await count("SELECT COUNT(*) AS n FROM enquiry_notes WHERE enquiry_id = ?", [id]));
  const r = await post("enquiries/delete", { id }, member);
  assert.equal(r.status, 200);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE id = ?", [id]), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiry_notes WHERE enquiry_id = ?", [id]), 0);
  assert.equal((await get(`enquiries/get?id=${id}`, member)).status, 404);
});

test("retention deletes only 'Not a fit' enquiries marked longer ago than the setting", async () => {
  const c = await db();
  const ago = (months: number): string => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString(); };
  const add = (id: string, stage: string, stageAt: string): Promise<unknown> =>
    c.execute({ sql: "INSERT INTO enquiries (id, created_at, name, email, consent_at, stage, stage_at) VALUES (?, ?, ?, 'r@example.org', ?, ?, ?)", args: [id, ago(30), id, ago(30), stage, stageAt] });
  await add("r-old-nofit", "not_a_fit", ago(13));
  await add("r-new-nofit", "not_a_fit", ago(11));
  await add("r-old-won", "won", ago(20));
  await add("r-old-new", "new", ago(20));
  await c.execute({ sql: "INSERT INTO enquiry_notes (enquiry_id, text) VALUES ('r-old-nofit', 'n')", args: [] });
  const run = await applyRetention(c, { force: true });
  assert.equal(run.enquiries, 1);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE id LIKE 'r-%'"), 3);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiries WHERE id = 'r-old-nofit'"), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM enquiry_notes WHERE enquiry_id = 'r-old-nofit'"), 0);
  // A shorter period, set in Web settings, takes the other one too; "keep" deletes nothing.
  await saveForm({ keepNotAFitMonths: null });
  await c.execute({ sql: "UPDATE enquiries SET stage_at = ? WHERE id = 'r-new-nofit'", args: [ago(40)] });
  assert.equal((await applyRetention(c, { force: true })).enquiries ?? 0, 0);
  await saveForm({ keepNotAFitMonths: 6 });
  assert.equal((await applyRetention(c, { force: true })).enquiries, 1);
  await saveForm({});
  // Only the listed choices are accepted.
  const bad = await post("website/settings", { settings: { ...DEFAULT_WEB_SETTINGS, contactForm: { ...DEFAULT_CONTACT_FORM, keepNotAFitMonths: 7 } } }, admin);
  assert.equal(bad.status, 400);
});

test("the admin backup includes enquiries and their notes", async () => {
  const b = await reply<Backup>(await get("team/backup?download=1", admin));
  assert.ok(Array.isArray(b.tables.enquiries) && b.tables.enquiries.length >= 3);
  assert.ok(Array.isArray(b.tables.enquiry_notes) && b.tables.enquiry_notes.length >= 1);
  assert.equal((await reply<BackupSummary>(await get("team/backup", admin))).enquiries, await count("SELECT COUNT(*) AS n FROM enquiries"));
});

test("enquiries are never in search or Insights", async () => {
  const sample = sampleForm();
  assert.equal((await post("forms", { definition: sample }, admin)).status, 201);
  assert.equal((await post("forms/publish", { id: sample.id, version: 1, override: true }, admin)).status, 200);
  for (const scope of ["all", "forms", "answers", "team"]) {
    const r = await search(getRequest(`search?q=${encodeURIComponent("Amina Otieno partnership Kakuma")}&scope=${scope}`, { cookie: admin }));
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(!text.includes("Amina") && !text.includes("amina@example.org"), `search (${scope}) has no enquiry`);
  }
  const data = await get(`insights/data?form=${encodeURIComponent(sample.id)}`, admin);
  assert.equal(data.status, 200);
  assert.ok(!(await data.text()).includes("Amina"));
  assert.equal(await count("SELECT COUNT(*) AS n FROM search_index WHERE text LIKE '%Amina%'"), 0);
});

test("every change to enquiries moves the enquiries area, which refreshes the inbox, Home and the dashboard", async () => {
  const c = await db();
  const v = async (): Promise<number> => Number((await one<{ v: number }>(c, "SELECT v FROM app_changes WHERE key = 'enquiries'"))?.v ?? 0);
  let before = await v();
  assert.equal((await sendJson(good({ name: "Live Arrival" }))).status, 200);
  assert.ok((await v()) > before, "a new enquiry");
  const id = await latestId();
  before = await v();
  await post("enquiries/update", { id, note: "Seen" }, admin);
  assert.ok((await v()) > before, "a note");
  before = await v();
  await post("enquiries/delete", { id }, admin);
  assert.ok((await v()) > before, "a delete");
  // Studio refreshes the inbox, the open enquiry, the dashboard and Home when the area moves (app/lib/live.ts).
  assert.match(readFileSync("app/lib/live.ts", "utf8"), /case "enquiries": return \[keys\.enquiries, keys\.home/);
  const forms = await one<{ v: number }>(c, "SELECT v FROM app_changes WHERE key = 'forms'");
  assert.ok(forms, "other areas keep their own counters");
});
