// The website's contact form (on the contact page, "/contact"; see api/_lib/website.ts). Our own form: nothing is sent to
// another service, and the team sees each message in Studio under Team › Enquiries (no email is sent).
//
// GET  /api/public/contact - a fresh form token; the website's script asks for one once someone starts typing,
//   so the token's time is when they began rather than when the cached page was made.
// POST /api/public/contact - send a message. Works two ways:
//   - a plain form post (no JavaScript): answered with a redirect to "/contact?sent=1", which shows the
//     thank-you; a refusal is answered with the contact page again (not cached), showing what was typed and
//     what is wrong, with a new token so sending again works;
//   - from the website's script (Accept: application/json, or a JSON body): {ok: true}, or {error, problems}.
// Spam, without a CAPTCHA: a field people never see (filled in: answered as if sent, and dropped); the
// token's age (sent under 3 seconds after the page was made, or with a token over 3 days old or not ours, is
// refused); at most 30 tries and 5 messages an hour per connection (an IPv6 address counts by its /64) and
// 200 messages a day from everyone; length limits on every field, and at most 3 web addresses. Changes from
// another site's page are refused by the router (crossSite), which a post from the website itself passes;
// here a post must also say it came from the website (an Origin or Referer of this host: browsers send one
// with every form post, simple scripts often send neither). Each message turned away as a likely bot is
// counted per day and reason in contact_refusals (no address or content), for the Enquiries dashboard.
import { randomBytes } from "node:crypto";
import { db, one } from "../../_lib/db.js";
import { formToken, formTokenTime } from "../../_lib/auth.js";
import { clientKey, json, logEvent, pruneRateRows, readJson, HttpError } from "../../_lib/http.js";
import { getWebSettings, readTemplate, renderPage, escapeHtml, PAGE_HEADERS, HONEYPOT, SOURCE_FIELDS, type ContactState } from "../../_lib/website.js";
import { checkEnquiry, SOURCE_MAX, type EnquiryInput, type EnquiryProblem, type SpamReason } from "../../../shared/enquiries.js";
import { CONTACT_PAGE, type WebSettings } from "../../../shared/web-settings.js";
import type { Client } from "@libsql/client";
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

/**
 * Whether the post says it came from this site: its Origin, or (when a browser leaves Origin out) its Referer,
 * names this host. A post naming neither is not from a browser on the contact page.
 */
export function fromThisSite(request: Request): boolean {
  const host = new URL(request.url).host;
  const origin = request.headers.get("origin");
  try {
    if (origin && origin !== "null") return new URL(origin).host === host;
    return new URL(request.headers.get("referer") || "").host === host;
  } catch { return false; }
}

/** Counts a message turned away as a likely bot (today, by reason). Never breaks the request. */
export async function noteSpam(c: Client, reason: SpamReason): Promise<void> {
  try {
    await c.execute({ sql: "INSERT INTO contact_refusals (day, reason, n) VALUES (?, ?, 1) ON CONFLICT(day, reason) DO UPDATE SET n = n + 1", args: [new Date().toISOString().slice(0, 10), reason] });
  } catch (err) { console.error("contact form: spam count not kept", err); }
}

/** What a plain form post gets back when refused: the contact page again (never cached), with what was typed and what is wrong. */
function refusedPage(settings: WebSettings, status: number, state: ContactState): Response {
  const template = readTemplate("contact");
  const headers = { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };
  let token = "";
  try { token = formToken(); } catch { /* none */ }
  if (!template) {
    const message = state.error ?? state.problems?.[0]?.message ?? "Your message wasn't sent.";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Message not sent - Subvators Hub</title></head>`
      + `<body><main><h1>Message not sent</h1><p>${escapeHtml(message)}</p><p><a href="${CONTACT_PAGE}">Back to the contact page</a></p></main></body></html>`, { status, headers });
  }
  // A form switched off shows why (the email to write to is on the page).
  return new Response(renderPage(template, settings, { ...state, token }), { status, headers });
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
  const sent = (): Response => (wantsJson ? json({ ok: true } satisfies ContactSent) : new Response(null, { status: 303, headers: { location: `${CONTACT_PAGE}?sent=1`, "cache-control": "no-store" } }));
  /** Turned away as a likely bot: counted, then refused (or, for the trap, answered as if sent). */
  const spam = async (reason: SpamReason, answer: () => Response): Promise<Response> => { await noteSpam(c, reason); return answer(); };

  if (!form.enabled) return refuse(403, `The contact form is closed. Write to ${settings.contactEmail} instead.`);

  const who = clientKey(request);
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const count = async (key: string, since: string): Promise<number> => Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", [key, since]))?.n ?? 0);
  if ((await count("contact-try|" + who, hourAgo)) >= TRIES_PER_HOUR) return spam("rate", () => refuse(429, "Too many tries from this connection. Try again in an hour."));
  await c.execute({ sql: "INSERT INTO rate_events (key) VALUES (?)", args: ["contact-try|" + who] });

  // Neither Origin nor Referer of this site: not a browser on the contact page.
  if (!fromThisSite(request)) return spam("origin", () => refuse(403, `Send your message from the contact page at ${new URL(request.url).host}${CONTACT_PAGE}, or write to ${settings.contactEmail}.`));

  // Filled in by a script that fills every field: answered like a real message, so it learns nothing, and dropped.
  if (fields[HONEYPOT]) return spam("trap", sent);

  // The page's token: missing (the hidden field left out), forged, from the future or too old.
  const madeAt = typeof fields.t === "string" ? formTokenTime(fields.t) : null;
  const age = madeAt === null ? NaN : Date.now() - madeAt;
  if (madeAt === null || age > MAX_TOKEN_AGE_MS || age < -60_000) return spam("token", () => refuse(400, "This page was open too long, so your message wasn't sent. Send it again.", undefined, true));
  if (age < MIN_TOKEN_AGE_MS) return spam("too-fast", () => refuse(400, "That was very quick. Wait a few seconds, then send it again."));

  const checked = checkEnquiry(form, values as EnquiryInput);
  if (!checked.ok) return refuse(400, checked.problems[0]?.message ?? "Check the form.", checked.problems);

  if ((await count("contact|" + who, hourAgo)) >= SENDS_PER_HOUR) return spam("rate", () => refuse(429, `You've sent several messages already. Try again in an hour, or write to ${settings.contactEmail}.`));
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
