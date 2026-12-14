// Web settings: changed in Studio with the "website" scope, checked by one set of rules, and filled into the
// public homepage ("/") and the contact page ("/contact") by the router function, escaped, with the defaults
// when nothing (or nothing usable) is stored, CDN cache headers, the pages' security headers and no cookies.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { useTestDatabase, post as send, get as fetchGet, reply, errorOf, cookieOf, signInAdmin, BASE } from "./helpers.js";
import { db, resetForTests } from "../api/_lib/db.js";
import { GET, HEAD } from "../api/router.js";
import { PAGE_CACHE, FALLBACK_CACHE, PAGE_HEADERS, escapeHtml, renderHome, renderPage } from "../api/_lib/website.js";
import { checkWebSettings, homeTemplateFile, pageTemplateFile, storedWebSettings, DEFAULT_CONTACT_FORM, DEFAULT_WEB_SETTINGS, MAX_FOOTER_LINKS, SECTIONS, type WebSettings } from "../shared/web-settings.js";
import { formTokenTime } from "../api/_lib/auth.js";
import { SCOPES, type Scope } from "../shared/scopes.js";
import type { WebSettingsRefused, WebSettingsReply, WebSettingsSaved } from "../shared/api/website.js";
import type { MemberAdded } from "../shared/api/team-members.js";

const BREAKGLASS = "vercel-breakglass-value-0077";
useTestDatabase("web", { BREAKGLASS_PASSWORD: BREAKGLASS });

// The built pages the function fills in, as app/build.ts leaves them (here: the source pages, under their own names).
const OUT = `sv-test-${process.pid}`;
const source = readFileSync("app/index.html", "utf8");
const contactSource = readFileSync("app/contact/index.html", "utf8");
const templateFile = join(process.cwd(), homeTemplateFile(OUT));
const previousOut = process.env.SV_OUT;
process.env.SV_OUT = OUT;
mkdirSync(dirname(templateFile), { recursive: true });
writeFileSync(templateFile, source);
writeFileSync(join(process.cwd(), pageTemplateFile(OUT, "contact")), contactSource);
after(() => {
  rmSync(dirname(templateFile), { recursive: true, force: true });
  if (previousOut === undefined) delete process.env.SV_OUT; else process.env.SV_OUT = previousOut;
});

let admin = "", member = "";
const EMAIL = "web@example.org";
const page = (method = "GET"): Promise<Response> => (method === "HEAD" ? HEAD : GET)(new Request(`${BASE}/api/router?__path=website/page`, { method }));
const contactPage = (query = "", method = "GET"): Promise<Response> => (method === "HEAD" ? HEAD : GET)(new Request(`${BASE}/api/router?__path=website/contact${query}`, { method }));
const save = (settings: unknown, cookie = admin): Promise<Response> => send("website/settings", { settings }, cookie);
const settingsWith = (change: Partial<WebSettings>): WebSettings => ({ ...structuredClone(DEFAULT_WEB_SETTINGS), ...change });
const problemsOf = (input: unknown): string[] => { const c = checkWebSettings(input); return c.ok ? [] : c.problems.map((p) => `${p.field}: ${p.message}`); };
const jsonLd = (html: string): { "@graph": Record<string, unknown>[] } => {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "the page has its JSON-LD");
  return JSON.parse(m[1] ?? "") as { "@graph": Record<string, unknown>[] };
};
/** The page with its contact form token taken out: the token (when the page was made) is the one part that differs per render. */
const withoutToken = (html: string): string => html.replace(/(<input type="hidden" name="t" value=")[^"]*(">)/, "$1$2");
const tokenOf = (html: string): string => /<input type="hidden" name="t" value="([^"]*)">/.exec(html)?.[1] ?? "";
const org = (html: string): Record<string, unknown> => jsonLd(html)["@graph"].find((n) => n["@type"] === "NGO") ?? {};

async function give(scopes: Scope[]): Promise<void> {
  const r = await send("team/update", { email: EMAIL, action: "scopes", scopes }, admin);
  assert.equal(r.status, 200, await r.clone().text());
}

test("setup: an admin and a member", async () => {
  admin = await signInAdmin(BREAKGLASS);
  const temp = (await reply<MemberAdded>(await send("team", { name: "Web Editor", email: EMAIL }, admin))).temporaryPassword;
  member = cookieOf(await send("auth/login", { email: EMAIL, password: temp }));
  member = cookieOf(await send("auth/password", { current: temp, next: "the long rains in kitale" }, member));
  assert.ok(admin && member);
});

test("the source pages are exactly what the defaults make, with every section a button can go to", () => {
  for (const name of ["header-button", "hero-buttons", "footer-actions"]) {
    assert.ok(source.includes(`<!-- web:${name} -->`) && source.includes(`<!-- /web:${name} -->`), `marker ${name}`);
  }
  for (const name of ["header-button", "contact-intro", "contact-details", "contact-form", "contact-footer"]) {
    assert.ok(contactSource.includes(`<!-- web:${name} -->`) && contactSource.includes(`<!-- /web:${name} -->`), `contact page marker ${name}`);
  }
  assert.equal(renderHome(source, DEFAULT_WEB_SETTINGS), source);
  assert.equal(renderPage(contactSource, DEFAULT_WEB_SETTINGS), contactSource);
  // The form is on its own page now: the homepage's footer is its short call to action again.
  assert.ok(!source.includes("<form") && !source.includes("web:contact-form"), "no form on the homepage");
  assert.match(source, /<a class="button button-primary nav-cta" href="\/contact\?from=header">Partner<\/a>/);
  assert.match(source, /<a class="button button-outline" href="\/contact\?from=hero-2">Partner with us<\/a>/);
  assert.match(source, /<a class="button button-paper" href="\/contact\?from=footer">Start a conversation<\/a>/);
  for (const s of SECTIONS) assert.ok(source.includes(` id="${s.id}"`), `section #${s.id} is on the page`);
  assert.equal(org(source).email, DEFAULT_WEB_SETTINGS.contactEmail);
  assert.deepEqual(org(source).sameAs, [DEFAULT_WEB_SETTINGS.social.instagram]);
});

test("only people with the website scope can read or change the settings", async () => {
  assert.equal((await fetchGet("website/settings")).status, 401);
  assert.equal((await save(DEFAULT_WEB_SETTINGS, "")).status, 401);
  // Members start without it.
  assert.equal((await fetchGet("website/settings", member)).status, 403);
  assert.match(await errorOf(await fetchGet("website/settings", member)), /don't have access to Website/);
  assert.equal((await save(DEFAULT_WEB_SETTINGS, member)).status, 403);
  // Every other scope together doesn't open it either.
  await give(SCOPES.map((s) => s.id).filter((s): s is Scope => s !== "website" && s !== "team"));
  assert.equal((await fetchGet("website/settings", member)).status, 403);
  await give(["website"]);
  const d = await reply<WebSettingsReply>(await fetchGet("website/settings", member));
  assert.deepEqual(d.settings, DEFAULT_WEB_SETTINGS);
  assert.equal(d.updatedAt, null);
  // Admins have every scope.
  assert.equal((await fetchGet("website/settings", admin)).status, 200);
  // A save sent from another site's page is refused like every other change.
  assert.equal((await send("website/settings", { settings: DEFAULT_WEB_SETTINGS }, member, { origin: "https://evil.example" })).status, 403);
});

test("the rules: https, mailto, tel and the page's sections only; real emails; short labels", () => {
  assert.deepEqual(problemsOf(DEFAULT_WEB_SETTINGS), []);
  const bad = (change: Partial<WebSettings>, field: string, message: RegExp): void => {
    const c = checkWebSettings(settingsWith(change));
    assert.equal(c.ok, false, `${field} should be refused`);
    const p = c.ok ? undefined : c.problems.find((x) => x.field === field);
    assert.ok(p, `a problem for ${field}: ${problemsOf(settingsWith(change)).join("; ")}`);
    assert.match(p.message, message);
  };
  for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,<b>x</b>", "http://example.org/", "vbscript:x", "//evil.example/", "https://exa mple.org/", "https://example.org/\"onmouseover=\"x", "https://user:pw@example.org/"]) {
    bad({ headerButton: { label: "Partner", target: url } }, "headerButton.target", /./);
    bad({ social: { ...DEFAULT_WEB_SETTINGS.social, linkedin: url } }, "social.linkedin", /./);
    bad({ footerLinks: [{ label: "Link", url }] }, "footerLinks.0.url", /./);
  }
  bad({ heroPrimary: { label: "Go", target: "#nowhere" } }, "heroPrimary.target", /no section/);
  bad({ heroPrimary: { label: "Go", target: "" } }, "heroPrimary.target", /where it goes/);
  bad({ social: { ...DEFAULT_WEB_SETTINGS.social, whatsapp: "mailto:a@b.org" } }, "social.whatsapp", /https/);
  bad({ heroSecondary: { label: "Write", target: "mailto:not-an-email" } }, "heroSecondary.target", /email address/);
  bad({ heroSecondary: { label: "Write", target: "mailto:a@b.org?subject=x" } }, "heroSecondary.target", /email address/);
  bad({ heroSecondary: { label: "Call", target: "tel:call me" } }, "heroSecondary.target", /phone number/);
  for (const email of ["", "hello", "hello@", "a@b", "a b@c.org", "a@b.org\"><script>", "x".repeat(250) + "@b.org"]) bad({ contactEmail: email }, "contactEmail", /email/i);
  bad({ headerButton: { label: "x".repeat(41), target: "#contact" } }, "headerButton.label", /at most 40/);
  bad({ headerButton: { label: "   ", target: "#contact" } }, "headerButton.label", /some words/);
  bad({ contactButtonLabel: "y".repeat(41) }, "contactButtonLabel", /at most 40/);
  bad({ footerLinks: [{ label: "z".repeat(41), url: "https://a.org/" }] }, "footerLinks.0.label", /at most 40/);
  bad({ footerLinks: Array.from({ length: MAX_FOOTER_LINKS + 1 }, (_, i) => ({ label: `L${i}`, url: "https://a.org/" })) }, "footerLinks", /at most 4/);
  // What is allowed, tidied.
  const ok = checkWebSettings(settingsWith({
    headerButton: { label: "  Talk   to us ", target: " mailto:team@example.org " },
    heroPrimary: { label: "Call", target: "tel:+254700000000" },
    heroSecondary: { label: "Read", target: "https://example.org/report?x=1&y=2#top" },
    footerLinks: [{ label: "Advisory", url: "#advisory" }],
    social: { ...DEFAULT_WEB_SETTINGS.social, instagram: "", youtube: "https://www.youtube.com/@subvators" },
  }));
  assert.ok(ok.ok, problemsOf(ok).join("; "));
  assert.equal(ok.settings.headerButton.label, "Talk to us");
  assert.equal(ok.settings.headerButton.target, "mailto:team@example.org");
  assert.deepEqual(ok.settings.contactForm, DEFAULT_CONTACT_FORM, "no contact form sent: the default one");
});

test("the contact page is a target; buttons saved as #contact (the old footer form) go to it", () => {
  assert.deepEqual(problemsOf(settingsWith({ heroPrimary: { label: "Write", target: "/contact" }, footerLinks: [{ label: "Contact", url: "/contact" }] })), []);
  for (const target of ["/nowhere", "/contact/", "/studio", "//evil.example/contact"]) {
    const c = checkWebSettings(settingsWith({ heroPrimary: { label: "Go", target } }));
    assert.equal(c.ok, false, target);
  }
  const old = { ...structuredClone(DEFAULT_WEB_SETTINGS), headerButton: { label: "Partner", target: "#contact" }, heroSecondary: { label: "Partner with us", target: "#contact" }, footerLinks: [{ label: "Write", url: "#contact" }] };
  const read = storedWebSettings(JSON.stringify(old));
  assert.equal(read.headerButton.target, "/contact");
  assert.equal(read.heroSecondary.target, "/contact");
  assert.equal(read.footerLinks[0]?.url, "/contact");
  assert.ok(!SECTIONS.some((s) => (s.id as string) === "contact"), "the footer is no longer offered as where the form is");
  // A link to the contact page says which button it is (?from=), so the enquiry can note it.
  const html = renderHome(source, read);
  assert.ok(html.includes('<a class="button button-primary nav-cta" href="/contact?from=header">Partner</a>'));
  assert.ok(html.includes('<a class="text-link" href="/contact?from=link-1">Write</a>'));
});

test("bad settings are refused by the server with every problem by field, and nothing is stored", async () => {
  const r = await save(settingsWith({ headerButton: { label: "Go", target: "javascript:alert(1)" }, contactEmail: "nope" }));
  assert.equal(r.status, 400);
  const body = await reply<WebSettingsRefused>(r);
  assert.deepEqual(body.problems.map((p) => p.field).sort(), ["contactEmail", "headerButton.target"]);
  assert.ok(body.error);
  assert.equal((await reply<WebSettingsReply>(await fetchGet("website/settings", admin))).updatedAt, null);
});

test("with nothing saved, / is the built page unchanged, cached by the CDN, with the page's headers and no cookies", async () => {
  const r = await page();
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.equal(html, source);
  assert.match(r.headers.get("content-type") ?? "", /^text\/html/);
  assert.equal(r.headers.get("cache-control"), PAGE_CACHE);
  assert.match(PAGE_CACHE, /public/);
  assert.match(PAGE_CACHE, /s-maxage=300/);
  assert.equal(r.headers.get("set-cookie"), null);
  for (const [k, v] of Object.entries(PAGE_HEADERS)) assert.equal(r.headers.get(k), v, k);
  // A signed-in visitor gets the same page and no cookie either: nothing per person is read or set.
  const signedIn = await GET(new Request(`${BASE}/api/router?__path=website/page`, { headers: { cookie: admin } }));
  assert.equal(withoutToken(await signedIn.text()), source);
  assert.equal(signedIn.headers.get("set-cookie"), null);
  const head = await page("HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("with nothing saved, /contact is its built page with a fresh token, cached the same way, with the same headers and no cookies", async () => {
  const r = await contactPage();
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.equal(withoutToken(html), contactSource);
  // The contact form carries a token saying when this copy was made; nothing else differs.
  const made = formTokenTime(tokenOf(html));
  assert.ok(made !== null && Math.abs(Date.now() - made) < 60_000, "a fresh, signed token");
  assert.match(r.headers.get("content-type") ?? "", /^text\/html/);
  assert.equal(r.headers.get("cache-control"), PAGE_CACHE);
  assert.equal(r.headers.get("set-cookie"), null);
  for (const [k, v] of Object.entries(PAGE_HEADERS)) assert.equal(r.headers.get(k), v, k);
  const signedIn = await GET(new Request(`${BASE}/api/router?__path=website/contact`, { headers: { cookie: admin } }));
  assert.equal(withoutToken(await signedIn.text()), contactSource);
  assert.equal(signedIn.headers.get("set-cookie"), null);
  assert.equal(await (await contactPage("", "HEAD")).text(), "");
  // Part of the website, for search engines too: its own title, description, canonical address and link preview.
  assert.match(html, /<title>Contact Subvators Hub[^<]*<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{40,}">/);
  assert.ok(html.includes('<link rel="canonical" href="https://subvators.org/contact">'));
  assert.ok(html.includes('<meta property="og:url" content="https://subvators.org/contact">'));
  assert.match(html, /<meta name="robots" content="index, follow/);
  assert.ok(html.includes('<link rel="stylesheet" href="../site/site.css">'), "the website's own look");
  assert.ok(html.includes('<a href="/#field">About Us</a>'), "the website's menu, pointing back to the homepage");
  assert.ok(readFileSync("sitemap.xml", "utf8").includes("<loc>https://subvators.org/contact</loc>"));
});

test("/contact?from= notes which button led there; /contact?sent=1 thanks without anything personal", async () => {
  const via = (html: string): string => /<input type="hidden" name="via" value="([^"]*)">/.exec(html)?.[1] ?? "?";
  assert.equal(via(await (await contactPage("&from=hero-2")).text()), "Partner with us");
  assert.equal(via(await (await contactPage("&from=header")).text()), "Partner");
  assert.equal(via(await (await contactPage("&from=footer")).text()), "Start a conversation");
  assert.equal(via(await (await contactPage("&from=<script>")).text()), "", "anything else is ignored");
  const thanks = await (await contactPage("&sent=1")).text();
  assert.match(thanks, /Message sent/);
  assert.ok(thanks.includes(DEFAULT_CONTACT_FORM.thanks));
  assert.ok(!thanks.includes("<form"));
  assert.ok(thanks.includes('<a class="text-link" href="/contact">Send another message</a>'));
});

test("vercel.json sends / and /contact to the function, ships the built pages with it, and gives both the same headers", () => {
  type Rule = { source: string; headers: { key: string; value: string }[] };
  const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { cleanUrls: boolean; trailingSlash: boolean; rewrites: { source: string; destination: string }[]; headers: Rule[]; functions: Record<string, { includeFiles?: string }> };
  assert.deepEqual(v.rewrites.find((r) => r.source === "/"), { source: "/", destination: "/api/router?__path=website/page" });
  assert.deepEqual(v.rewrites.find((r) => r.source === "/contact"), { source: "/contact", destination: "/api/router?__path=website/contact" });
  assert.equal(v.cleanUrls, true);
  assert.equal(v.trailingSlash, false);
  const shipped = v.functions["api/router.ts"]?.includeFiles ?? "";
  assert.equal(shipped, "build/dist/{home,contact}.html");
  for (const p of ["home", "contact"] as const) assert.ok(shipped.replace("{home,contact}", p) === pageTemplateFile("dist", p), p);
  for (const path of ["/", "/contact"]) {
    const forPath = Object.fromEntries(v.headers.filter((h) => h.source === path || h.source === "/(.*)").flatMap((h) => h.headers.map((x) => [x.key, x.value])));
    assert.deepEqual(forPath, PAGE_HEADERS, path);
  }
  // The build moves both pages out of dist/ (a dist/index.html would be served instead of the function).
  const build = readFileSync("app/build.ts", "utf8");
  assert.match(build, /movePage\("home", "index\.html"/);
  assert.match(build, /movePage\("contact", "contact\/index\.html"/);
  assert.match(build, /rename\(resolve\(out, built\), to\)/);
});

test("saved settings are filled in, escaped, and the JSON-LD stays valid", async () => {
  const sneaky = `<script>alert("x")</script> & 'co'`;
  const settings = settingsWith({
    headerButton: { label: sneaky, target: "#evidence" },
    heroPrimary: { label: "Our partners", target: "#ledger" },
    heroSecondary: { label: "Email us", target: "mailto:partners@example.org" },
    contactEmail: "partners@example.org",
    contactButtonLabel: "Say hello",
    social: { ...DEFAULT_WEB_SETTINGS.social, linkedin: "https://www.linkedin.com/company/subvators/", tiktok: "https://www.tiktok.com/@subvators?a=1&b=2" },
    footerLinks: [{ label: "Annual report", url: "https://example.org/report.pdf" }, { label: "Call", url: "tel:+254700000000" }],
  });
  const r = await save(settings);
  assert.equal(r.status, 200, await r.clone().text());
  const saved = await reply<WebSettingsSaved>(r);
  assert.equal(saved.settings.headerButton.label, sneaky.replace(/\s+/g, " "));
  assert.equal(saved.updatedBy, "breakglass");

  const html = await (await page()).text();
  assert.ok(!html.includes(sneaky), "the label is never written as HTML");
  assert.ok(!html.includes("<script>alert"), "no script from a label");
  assert.ok(html.includes(`<a class="button button-primary nav-cta" href="#evidence">${escapeHtml(sneaky)}</a>`));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;co&#39;"));
  assert.ok(html.includes(`<a class="button button-primary" href="#ledger">Our partners</a>`));
  assert.ok(html.includes(`<a class="button button-outline" href="mailto:partners@example.org">Email us</a>`));
  assert.ok(html.includes(`<a class="button button-paper" href="/contact?from=footer">Say hello</a>`), "the footer's button goes to the contact page");
  assert.ok(html.includes(`<a class="text-link" href="mailto:partners@example.org">partners@example.org</a>`), "with the email beside it");
  assert.ok(html.includes(`<a class="text-link" href="https://example.org/report.pdf">Annual report</a>`));
  assert.ok(html.includes(`<a class="text-link" href="tel:+254700000000">Call</a>`));
  assert.ok(html.includes(`<a class="text-link" href="https://www.tiktok.com/@subvators?a=1&amp;b=2">TikTok</a>`), "& in an address is escaped");
  // Social links in their fixed order, after the footer links; the old ones are gone.
  const footer = /<!-- web:footer-actions -->([\s\S]*?)<!-- \/web:footer-actions -->/.exec(html)?.[1] ?? "";
  assert.deepEqual([...footer.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ["Say hello", "partners@example.org", "Annual report", "Call", "Instagram", "LinkedIn", "TikTok"]);
  assert.ok(!html.includes("hello@subvatorshub.org"));
  assert.ok(!html.includes(">subvators.org</a>"));
  // Everything outside the marked parts and the JSON-LD is untouched.
  const strip = (s: string): string => s.replace(/<!-- web:([a-z-]+) -->[\s\S]*?<!-- \/web:\1 -->/g, "").replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "");
  assert.equal(strip(html), strip(source));
  // Search-engine details: valid JSON with the new email and profiles, and nothing else changed.
  const o = org(html);
  assert.equal(o.email, "partners@example.org");
  assert.deepEqual(o.sameAs, ["https://www.instagram.com/subvators_hub3/", "https://www.linkedin.com/company/subvators/", "https://www.tiktok.com/@subvators?a=1&b=2"]);
  assert.equal(o.name, "Subvators Hub");
  assert.equal(jsonLd(html)["@graph"].length, 2);

  // The contact page: the same header button, the email and profiles beside the form, every value escaped.
  const contact = await (await contactPage()).text();
  assert.ok(contact.includes(`<a class="button button-primary nav-cta" href="#evidence">${escapeHtml(sneaky)}</a>`));
  assert.ok(contact.includes(`<dd><a class="text-link" href="mailto:partners@example.org">partners@example.org</a></dd>`));
  assert.ok(contact.includes(`<a class="text-link" href="https://www.tiktok.com/@subvators?a=1&amp;b=2">TikTok</a>`));
  assert.ok(!contact.includes("<script>alert"));
  assert.ok(!contact.includes("hello@subvatorshub.org"));
  const strip2 = (s: string): string => s.replace(/<!-- web:([a-z-]+) -->[\s\S]*?<!-- \/web:\1 -->/g, "");
  assert.equal(strip2(contact), strip2(contactSource), "only the marked parts change");
});

test("no value can close the JSON-LD script, even one the rules would refuse", () => {
  const s = settingsWith({ contactEmail: "a@b.org", social: { ...DEFAULT_WEB_SETTINGS.social, x: "https://x.com/</script><script>alert(1)</script>" } });
  const html = renderHome(source, s);
  const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
  assert.ok(!ld.includes("<"), "no < inside the JSON-LD");
  assert.deepEqual((JSON.parse(ld) as { "@graph": { sameAs?: string[] }[] })["@graph"][0]?.sameAs?.[1], "https://x.com/</script><script>alert(1)</script>");
  // No social links: sameAs is left out rather than empty.
  const none = renderHome(source, settingsWith({ social: { instagram: "", linkedin: "", facebook: "", x: "", youtube: "", whatsapp: "", tiktok: "" } }));
  assert.equal(org(none).sameAs, undefined);
  assert.ok(!/class="text-link" href="https:\/\/www\.instagram/.test(none));
});

test("Studio's view refreshes through the settings area of the change feed", async () => {
  const c = await db();
  const before = Number((await c.execute("SELECT v FROM app_changes WHERE key = 'settings'")).rows[0]?.v ?? 0);
  assert.equal((await save(DEFAULT_WEB_SETTINGS)).status, 200);
  const now = Number((await c.execute("SELECT v FROM app_changes WHERE key = 'settings'")).rows[0]?.v ?? 0);
  assert.ok(now > before);
  assert.match(readFileSync("app/lib/live.ts", "utf8"), /case "settings": return \[[^\]]*keys\.website/);
});

test("saving without a contact form keeps the stored one; a contact form sent is checked and saved", async () => {
  const c = await db();
  const custom = { ...structuredClone(DEFAULT_CONTACT_FORM), heading: "Write to the hub" };
  assert.equal((await save(settingsWith({ contactForm: custom }))).status, 200);
  const { contactForm: _drop, ...withoutForm } = settingsWith({ contactButtonLabel: "Write to us" });
  assert.equal((await save(withoutForm)).status, 200);
  const row = (await c.execute("SELECT value FROM app_settings WHERE key = 'website'")).rows[0];
  const stored = JSON.parse(String(row?.value)) as WebSettings;
  assert.equal(stored.contactForm.heading, "Write to the hub");
  assert.equal(stored.contactButtonLabel, "Write to us");
  const bad = await save(settingsWith({ contactForm: { ...custom, heading: "" } }));
  assert.equal(bad.status, 400);
  assert.deepEqual((await reply<WebSettingsRefused>(bad)).problems.map((p) => p.field), ["contactForm.heading"]);
  assert.equal((await save(DEFAULT_WEB_SETTINGS)).status, 200);
});

test("damaged settings, or a database that can't be read, serve the built page as it is", async () => {
  const c = await db();
  await c.execute({ sql: "UPDATE app_settings SET value = '{\"headerButton\":{\"label\":\"x\",\"target\":\"javascript:alert(1)\"}}' WHERE key = 'website'", args: [] });
  const damaged = await page();
  assert.equal(withoutToken(await damaged.text()), source);
  assert.equal(damaged.headers.get("cache-control"), PAGE_CACHE);
  // The database refused (here: a production deployment pointed at the wrong database).
  const saved = { ...process.env };
  Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "production", TURSO_DATABASE_URL: "libsql://another.turso.io", TURSO_AUTH_TOKEN: "t" });
  resetForTests();
  try {
    const r = await page();
    assert.equal(r.status, 200);
    assert.equal(withoutToken(await r.text()), source);
    assert.equal(r.headers.get("cache-control"), FALLBACK_CACHE);
    assert.equal(r.headers.get("set-cookie"), null);
  } finally {
    for (const k of ["VERCEL", "VERCEL_ENV", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    resetForTests();
  }
});

test("without the built page the function says so instead of serving something else", async () => {
  rmSync(templateFile);
  try {
    const r = await page();
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("cache-control"), "no-store");
  } finally {
    writeFileSync(templateFile, source);
  }
});

test("without the built contact page, /contact says so too", async () => {
  const file = join(process.cwd(), pageTemplateFile(OUT, "contact"));
  rmSync(file);
  try {
    const r = await contactPage();
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("cache-control"), "no-store");
  } finally {
    writeFileSync(file, contactSource);
  }
});
