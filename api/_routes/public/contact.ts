// The website's contact form (the footer of "/", see api/_lib/website.ts). Our own form: nothing is sent to
// another service, and the team sees each message in Studio under Team › Enquiries (no email is sent).
//
// GET  /api/public/contact - a fresh form token; the website's script asks for one once someone starts typing,
//   so the token's time is when they began rather than when the cached page was made.
// POST /api/public/contact - send a message. Works two ways:
//   - a plain form post (no JavaScript): answered with a redirect to "/?sent=1#contact", which shows the
//     thank-you; a refusal is answered with the homepage again (not cached), showing what was typed and what
//     is wrong, with a new token so sending again works;
//   - from the website's script (Accept: application/json, or a JSON body): {ok: true}, or {error, problems}.
// Spam, without a CAPTCHA: a field people never see (filled in: answered as if sent, and dropped); the
// token's age (sent under 3 seconds after the page was made, or with a token over 3 days old or not ours, is
// refused); at most 30 tries and 5 messages an hour per connection (an IPv6 address counts by its /64) and
// 200 messages a day from everyone; length limits on every field, and at most 3 web addresses. Changes from
// another site's page are refused by the router (crossSite), which a post from the website itself passes.
import { randomBytes } from "node:crypto";
import { db, one } from "../../_lib/db.js";
import { formToken, formTokenTime } from "../../_lib/auth.js";
import { clientKey, json, logEvent, pruneRateRows, readJson, HttpError } from "../../_lib/http.js";
import { getWebSettings, readTemplate, renderHome, escapeHtml, PAGE_HEADERS, HONEYPOT, SOURCE_FIELDS, type ContactState } from "../../_lib/website.js";
import { checkEnquiry, SOURCE_MAX, type EnquiryInput, type EnquiryProblem } from "../../../shared/enquiries.js";
import type { WebSettings } from "../../../shared/web-settings.js";
import type { ContactRefused, ContactSent, ContactToken } from "../../../shared/api/enquiries.js";

/** A token younger than this was sent by a script, not a person. */
export const MIN_TOKEN_AGE_MS = 3_000;
/** The homepage is cached (5 minutes, then served while it refreshes), so a token can be older than the visit. */
export const MAX_TOKEN_AGE_MS = 3 * 86_400_000;
export const TRIES_PER_HOUR = 30;
export const SENDS_PER_HOUR = 5;
export const SENDS_PER_DAY = 200;
const MAX_BODY = 40_000;

export async function GET(): Promise<Response> {
  let token = "";
  try { token = formToken(); } catch { /* no SESSION_SECRET: sending says to try later */ }
  return json({ token } satisfies ContactToken, 200, { "cache-control": "no-store" });
}

type Fields = Record<string, string>;
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "boolean" || typeof v === "number" ? String(v) : "");

async function readFields(request: Request): Promise<{ fields: Fields; wantsJson: boolean }> {
  const type = request.headers.get("content-type") || "";
  const wantsJson = type.includes("application/json") || (request.headers.get("accept") || "").includes("application/json");
  if (type.includes("application/json")) {
    const body = await readJson(request, MAX_BODY);
    return { fields: Object.fromEntries(Object.entries(body).map(([k, v]) => [k, str(v)])), wantsJson };
  }
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "That message is too long.");
  return { fields: Object.fromEntries(new URLSearchParams(text)), wantsJson };
}

const clip = (v: string | undefined | null, max = SOURCE_MAX): string => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** Where the message came from: the hidden fields the website's script fills, else the page it was posted from (its Referer). */
function sourceOf(request: Request, f: Fields): { page: string; via: string; referrer: string; utm: [string, string, string] } {
  let refPage = "", refUtm = new URLSearchParams();
  try {
    const r = new URL(request.headers.get("referer") || "");
    if (r.host === new URL(request.url).host) { refPage = r.pathname; refUtm = r.searchParams; }
  } catch { /* no referrer */ }
  const page = clip(f.page) || refPage;
  const host = clip(f.ref, 120).toLowerCase();
  const utm = (k: string): string => clip(f[k] || refUtm.get(k), 100);
  return {
    page: page.startsWith("/") ? page.slice(0, SOURCE_MAX) : "",
    via: clip(f.via, 60),
    referrer: /^[a-z0-9.-]+$/.test(host) ? host : "",
    utm: [utm("utm_source"), utm("utm_medium"), utm("utm_campaign")],
  };
}

/** What a plain form post gets back when refused: the homepage again (never cached), with what was typed and what is wrong. */
function refusedPage(settings: WebSettings, status: number, state: ContactState): Response {
  const template = readTemplate();
  const headers = { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };
  let token = "";
  try { token = formToken(); } catch { /* none */ }
  if (!template || !settings.contactForm.enabled) {
    const message = state.error ?? state.problems?.[0]?.message ?? "Your message wasn't sent.";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Message not sent - Subvators Hub</title></head>`
      + `<body><main><h1>Message not sent</h1><p>${escapeHtml(message)}</p><p><a href="/#contact">Back to the website</a></p></main></body></html>`, { status, headers });
  }
  return new Response(renderHome(template, settings, { ...state, token }), { status, headers });
}

export async function POST(request: Request): Promise<Response> {
  const { fields, wantsJson } = await readFields(request);
  const c = await db();
  await pruneRateRows(c);
  const { settings } = await getWebSettings(c);
  const form = settings.contactForm;
  const values: ContactState["values"] = {
    name: fields.name, organisation: fields.organisation, email: fields.email, phone: fields.phone, type: fields.type, message: fields.message,
    consent: fields.consent, ...Object.fromEntries(SOURCE_FIELDS.map((n) => [n, fields[n]])),
  };
  const refuse = (status: number, error: string, problems?: EnquiryProblem[], token?: true): Response =>
    wantsJson
      ? json({ error, ...(problems ? { problems } : {}), ...(token ? { token } : {}) } satisfies ContactRefused, status)
      : refusedPage(settings, status, { values, problems, error: problems?.some((p) => p.field) ? undefined : error });
  const sent = (): Response => (wantsJson ? json({ ok: true } satisfies ContactSent) : new Response(null, { status: 303, headers: { location: "/?sent=1#contact", "cache-control": "no-store" } }));

  if (!form.enabled) return refuse(403, `The contact form is closed. Write to ${settings.contactEmail} instead.`);

  const who = clientKey(request);
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const count = async (key: string, since: string): Promise<number> => Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", [key, since]))?.n ?? 0);
  if ((await count("contact-try|" + who, hourAgo)) >= TRIES_PER_HOUR) return refuse(429, "Too many tries from this connection. Try again in an hour.");
  await c.execute({ sql: "INSERT INTO rate_events (key) VALUES (?)", args: ["contact-try|" + who] });

  // Filled in by a script that fills every field: answered like a real message, so it learns nothing, and dropped.
  if (fields[HONEYPOT]) return sent();

  const madeAt = formTokenTime(fields.t);
  const age = madeAt === null ? NaN : Date.now() - madeAt;
  if (madeAt === null || age > MAX_TOKEN_AGE_MS || age < -60_000) return refuse(400, "This page was open too long, so your message wasn't sent. Send it again.", undefined, true);
  if (age < MIN_TOKEN_AGE_MS) return refuse(400, "That was very quick. Wait a few seconds, then send it again.");

  const checked = checkEnquiry(form, values as EnquiryInput);
  if (!checked.ok) return refuse(400, checked.problems[0]?.message ?? "Check the form.", checked.problems);

  if ((await count("contact|" + who, hourAgo)) >= SENDS_PER_HOUR) return refuse(429, `You've sent several messages already. Try again in an hour, or write to ${settings.contactEmail}.`);
  const today = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM enquiries WHERE created_at > ?", [new Date(Date.now() - 864e5).toISOString()]))?.n ?? 0);
  if (today >= SENDS_PER_DAY) {
    await logEvent(c, "warn", "contact form: daily limit reached", { limit: SENDS_PER_DAY });
    return refuse(429, `We've had a lot of messages today. Please write to ${settings.contactEmail} instead.`);
  }

  const e = checked.enquiry, src = sourceOf(request, fields), now = new Date().toISOString();
  const id = randomBytes(9).toString("base64url");
  await c.batch([
    {
      sql: `INSERT INTO enquiries (id, created_at, name, organisation, email, phone, type_id, type_label, message, consent_at, source, via, referrer, utm_source, utm_medium, utm_campaign, stage_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, now, e.name, e.organisation, e.email, e.phone, e.typeId, e.typeLabel, e.message, now, src.page, src.via, src.referrer, ...src.utm, now, now],
    },
    { sql: "INSERT INTO rate_events (key) VALUES (?)", args: ["contact|" + who] },
  ], "write");
  await logEvent(c, "info", "enquiry received", { id, type: e.typeId || null });
  return sent();
}
