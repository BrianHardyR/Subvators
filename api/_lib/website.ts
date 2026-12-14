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
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";
import { one } from "./db.js";
import { homeTemplateFile, socialLinks, storedWebSettings, type WebSettings } from "../../shared/web-settings.js";

export const SETTINGS_KEY = "website";

/** Text or an attribute value made safe for HTML. */
export const escapeHtml = (v: string): string =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The stored settings with who saved them and when; the defaults when nothing is stored. */
export async function getWebSettings(c: Client): Promise<{ settings: WebSettings; updatedBy: string | null; updatedAt: string | null; contactForm: unknown }> {
  const row = await one<{ value: string | null; updated_by: string | null; updated_at: string | null }>(c, "SELECT value, updated_by, updated_at FROM app_settings WHERE key = ?", [SETTINGS_KEY]);
  let contactForm: unknown = null;
  try { contactForm = row?.value ? (JSON.parse(row.value) as { contactForm?: unknown }).contactForm ?? null : null; } catch { /* damaged: none */ }
  return { settings: storedWebSettings(row?.value), updatedBy: row?.updated_by ?? null, updatedAt: row?.updated_at ?? null, contactForm };
}

const link = (cls: string, href: string, label: string): string => `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;

/** What goes between each pair of markers, one element per entry. */
export function blocks(s: WebSettings): Record<string, string[]> {
  return {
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

/** The homepage with the settings filled in. Parts without their markers are left as they are. */
export function renderHome(template: string, s: WebSettings): string {
  let html = template;
  for (const [name, items] of Object.entries(blocks(s))) {
    const re = new RegExp(`([ \\t]*)<!-- web:${name} -->[\\s\\S]*?<!-- /web:${name} -->`);
    html = html.replace(re, (_m, indent: string) => {
      const line = "\n" + indent;
      return `${indent}<!-- web:${name} -->${line}${items.join(line)}${line}<!-- /web:${name} -->`;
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
