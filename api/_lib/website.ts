// The public homepage, with the web settings filled in (shared/web-settings.ts).
//
// "/" is served by the router function (vercel.json rewrites it to /api/router?__path=website/page), not as
// a file: app/build.ts keeps the page Vite built out of dist/ and writes it to build/<out>/home.html, which
// vercel.json's includeFiles ships with the function. Each request reads the settings and fills them into
// that page; Vercel's CDN keeps the result for 5 minutes (s-maxage), so the database is read about once per
// 5 minutes per region, and changes show without a redeploy. Nothing personal is read (no cookies) and
// nothing is set, so one cached copy serves everyone.
//
// The page marks what can change with comments: <!-- web:NAME --> ... <!-- /web:NAME -->. Only the text
// between a pair is replaced, and only with escaped values. The JSON-LD in <head> gets its "email" and
// "sameAs" from the settings too. The marked parts of app/index.html are exactly what the defaults make,
// so the page is the same whether or not anything was saved.
//
// The contact form (<!-- web:contact-form -->, in the footer) is a plain <form> posting to /api/public/contact,
// so it works without JavaScript. Each render puts a signed token in it saying when the page was made (see
// formToken in auth.ts); it is the only thing that differs between renders, and it is the same for everyone
// who gets that cached copy. "/?sent=1" shows the thank-you in place of the form (the same for everyone, so it
// can be cached too); nothing a visitor typed is ever put in a cached page.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";
import { one } from "./db.js";
import { CONTACT_FIELDS, homeTemplateFile, socialLinks, storedWebSettings, type ContactFieldId, type ContactFormSettings, type WebSettings } from "../../shared/web-settings.js";
import { ENQUIRY_MAX, type EnquiryProblem } from "../../shared/enquiries.js";

export const SETTINGS_KEY = "website";

/** Text or an attribute value made safe for HTML. */
export const escapeHtml = (v: string): string =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The stored settings with who saved them and when; the defaults when nothing is stored. */
export async function getWebSettings(c: Client): Promise<{ settings: WebSettings; updatedBy: string | null; updatedAt: string | null }> {
  const row = await one<{ value: string | null; updated_by: string | null; updated_at: string | null }>(c, "SELECT value, updated_by, updated_at FROM app_settings WHERE key = ?", [SETTINGS_KEY]);
  return { settings: storedWebSettings(row?.value), updatedBy: row?.updated_by ?? null, updatedAt: row?.updated_at ?? null };
}

const link = (cls: string, href: string, label: string): string => `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;

/**
 * What the contact form shows for one request: the token (when the page was made), the thank-you instead of the
 * form (sent), or, on the page answering a refused post without JavaScript, what was typed and what is wrong.
 */
export type ContactState = { token?: string; sent?: boolean; values?: Partial<Record<ContactFieldId | "consent" | "page" | "via" | "ref" | "utm_source" | "utm_medium" | "utm_campaign", string>>; problems?: EnquiryProblem[]; error?: string };

const AUTOCOMPLETE: Record<ContactFieldId, string> = { name: "name", organisation: "organization", email: "email", phone: "tel", type: "off", message: "off" };
const INPUT_TYPE: Partial<Record<ContactFieldId, string>> = { email: "email", phone: "tel" };
/** Hidden fields the website's script fills from the address and the page (where the message came from). */
export const SOURCE_FIELDS = ["page", "via", "ref", "utm_source", "utm_medium", "utm_campaign"] as const;
/** The trap: a field people never see, which form-filling scripts fill in. */
export const HONEYPOT = "website";

/** The contact form's HTML, one element per line (leading spaces nest it), every value escaped. */
export function contactFormLines(cf: ContactFormSettings, state: ContactState = {}): string[] {
  const e = escapeHtml;
  if (state.sent) {
    return [
      `<div class="contact contact-thanks" id="contact-thanks" role="status" tabindex="-1" data-contact>`,
      `  <h3 class="title contact-title">Message sent</h3>`,
      `  <p>${e(cf.thanks)}</p>`,
      `  <a class="text-link" href="/#contact">Send another message</a>`,
      `</div>`,
    ];
  }
  const v = state.values ?? {};
  const problems = state.problems ?? [];
  const problemOf = (id: string): string | undefined => problems.find((p) => p.field === id)?.message;
  const firstBad = problems.find((p) => p.field)?.field;
  const status = state.error ?? (problems.length && !firstBad ? problems[0]?.message : undefined);
  const lines: string[] = [
    `<div class="contact" data-contact>`,
    `  <h3 class="title contact-title" id="contact-form-title">${e(cf.heading)}</h3>`,
    ...(cf.intro ? [`  <p class="contact-intro">${e(cf.intro)}</p>`] : []),
    `  <form class="contact-form" method="post" action="/api/public/contact" aria-labelledby="contact-form-title" data-contact-form data-thanks="${e(cf.thanks)}">`,
    `    <p class="contact-status" role="alert" tabindex="-1" data-contact-status${status && !firstBad ? " autofocus" : ""}>${status ? e(status) : ""}</p>`,
  ];
  const describe = (id: string): string => {
    const bad = problemOf(id);
    return bad ? ` aria-invalid="true" aria-describedby="cf-${id}-error"${firstBad === id ? " autofocus" : ""}` : "";
  };
  const errorLine = (id: string): string[] => { const bad = problemOf(id); return bad ? [`      <p class="contact-error" id="cf-${id}-error">${e(bad)}</p>`] : []; };
  for (const def of CONTACT_FIELDS) {
    const f = cf.fields[def.id];
    if (!f.shown) continue;
    const id = def.id;
    const req = f.required ? " required" : "";
    const label = `      <label for="cf-${id}">${e(f.label)}${f.required ? "" : ` <span class="contact-optional">(optional)</span>`}</label>`;
    lines.push(`    <div class="contact-field">`, label);
    if (id === "type") {
      lines.push(`      <select id="cf-type" name="type"${req}${describe(id)}>`, `        <option value="">Choose one</option>`);
      for (const t of cf.types) lines.push(`        <option value="${e(t.id)}"${v.type === t.id ? " selected" : ""}>${e(t.label)}</option>`);
      lines.push(`      </select>`);
    } else if (id === "message") {
      lines.push(`      <textarea id="cf-message" name="message" rows="5" maxlength="${ENQUIRY_MAX.message}"${req}${describe(id)}>${e(v.message ?? "")}</textarea>`);
    } else {
      const value = v[id] ? ` value="${e(v[id] ?? "")}"` : "";
      lines.push(`      <input id="cf-${id}" name="${id}" type="${INPUT_TYPE[id] ?? "text"}" autocomplete="${AUTOCOMPLETE[id]}" maxlength="${ENQUIRY_MAX[id]}"${value}${req}${describe(id)}>`);
    }
    lines.push(...errorLine(id), `    </div>`);
  }
  lines.push(
    `    <div class="contact-field contact-check">`,
    `      <input id="cf-consent" name="consent" type="checkbox" value="yes"${v.consent ? " checked" : ""} required${describe("consent")}>`,
    `      <label for="cf-consent">${e(cf.consent)}</label>`,
    ...errorLine("consent"),
    `    </div>`,
    `    <div class="contact-trap" aria-hidden="true">`,
    `      <label for="cf-${HONEYPOT}">Leave this empty</label>`,
    `      <input id="cf-${HONEYPOT}" name="${HONEYPOT}" type="text" tabindex="-1" autocomplete="off">`,
    `    </div>`,
    `    <input type="hidden" name="t" value="${e(state.token ?? "")}">`,
    ...SOURCE_FIELDS.map((n) => `    <input type="hidden" name="${n}" value="${e(v[n] ?? "")}">`),
    `    <button class="button button-paper" type="submit">${e(cf.submitLabel)}</button>`,
    `  </form>`,
    `</div>`,
  );
  return lines;
}

/** What goes between each pair of markers, one element per entry. */
export function blocks(s: WebSettings, contact: ContactState = {}): Record<string, string[]> {
  return {
    "contact-form": s.contactForm.enabled ? contactFormLines(s.contactForm, contact) : [],
    "header-button": [link("button button-primary nav-cta", s.headerButton.target, s.headerButton.label)],
    "hero-buttons": [link("button button-primary", s.heroPrimary.target, s.heroPrimary.label), link("button button-outline", s.heroSecondary.target, s.heroSecondary.label)],
    "footer-actions": [
      link("button button-paper", "mailto:" + s.contactEmail, s.contactButtonLabel),
      ...s.footerLinks.map((l) => link("text-link", l.url, l.label)),
      ...socialLinks(s).map((l) => link("text-link", l.url, l.label)),
    ],
  };
}

// JSON inside <script>: "<" and the line separators JavaScript treats as line ends are written as escapes,
// so no value can close the script element.
const scriptJson = (v: unknown): string =>
  JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

type LdNode = Record<string, unknown>;
function fillJsonLd(html: string, s: WebSettings): string {
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (whole, open: string, body: string, close: string) => {
    let data: { "@graph"?: LdNode[] };
    try { data = JSON.parse(body) as { "@graph"?: LdNode[] }; } catch { return whole; }
    const org = data["@graph"]?.find((n) => n["@type"] === "NGO");
    if (!org) return whole;
    const sameAs = socialLinks(s).map((l) => l.url);
    if (org.email === s.contactEmail && JSON.stringify(org.sameAs ?? []) === JSON.stringify(sameAs)) return whole;
    org.email = s.contactEmail;
    if (sameAs.length) org.sameAs = sameAs; else delete org.sameAs;
    return `${open}${scriptJson(data)}${close}`;
  });
}

/**
 * The homepage with the settings filled in. Parts without their markers are left as they are. `contact` is
 * what the contact form shows for this request (its token, the thank-you, or a refused post's problems).
 */
export function renderHome(template: string, s: WebSettings, contact: ContactState = {}): string {
  let html = template;
  for (const [name, items] of Object.entries(blocks(s, contact))) {
    const re = new RegExp(`([ \\t]*)<!-- web:${name} -->[\\s\\S]*?<!-- /web:${name} -->`);
    html = html.replace(re, (_m, indent: string) => {
      const line = "\n" + indent;
      return `${indent}<!-- web:${name} -->${line}${items.length ? items.join(line) + line : ""}<!-- /web:${name} -->`;
    });
  }
  return fillJsonLd(html, s);
}

/** Where the built homepage is: next to the project (locally) or the function's files (/var/task on Vercel). */
export function templatePath(out = process.env.SV_OUT || "dist"): string | null {
  const file = homeTemplateFile(out);
  const candidates = [join(process.cwd(), file), fileURLToPath(new URL("../../" + file, import.meta.url))];
  return candidates.find((p) => existsSync(p)) ?? null;
}

const cached = new Map<string, string>();
/** The built homepage; kept in memory on Vercel (it never changes within a deployment), read fresh locally. */
export function readTemplate(): string | null {
  const path = templatePath();
  if (!path) return null;
  const known = cached.get(path);
  if (known) return known;
  const html = readFileSync(path, "utf8");
  if (process.env.VERCEL) cached.set(path, html);
  return html;
}

/** Cached by Vercel's CDN for 5 minutes, then served stale for up to a day while it refreshes. */
export const PAGE_CACHE = "public, max-age=0, s-maxage=300, stale-while-revalidate=86400";
/** When the settings couldn't be read: the defaults, cached only briefly so the settings return soon. */
export const FALLBACK_CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=600";

/**
 * The security headers vercel.json gives "/" (its "/(.*)" and "/" blocks). Vercel applies those to the
 * rewritten response as well, since headers match the address asked for; the function sends the same
 * ones so the page is protected however it is reached. A test keeps the two lists equal.
 */
export const PAGE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), payment=(), usb=(), geolocation=(self)",
};
