// GET /api/website/page - the public homepage with the web settings filled in. vercel.json rewrites "/"
// here; see api/_lib/website.ts for how it works and why it is cached by Vercel's CDN.
// Reads no cookies and sets none, so one cached copy serves everyone. If the settings can't be read, the
// page is served with the defaults (what app/index.html says), cached only briefly.
// servePage serves the contact page ("/contact", api/_routes/website/contact.ts) the same way.
import { db } from "../../_lib/db.js";
import { formToken } from "../../_lib/auth.js";
import { FALLBACK_CACHE, PAGE_CACHE, PAGE_HEADERS, getWebSettings, readTemplate, renderPage, type ContactState } from "../../_lib/website.js";
import { DEFAULT_WEB_SETTINGS, type SitePage, type WebSettings } from "../../../shared/web-settings.js";

/** A form token for a page made now, or "" when tokens can't be made (no SESSION_SECRET): sending then says to try later. */
export function pageToken(): string {
  try { return formToken(); } catch (err) { console.error("website page: no contact form token", err); return ""; }
}

/**
 * A built page with the settings filled in, cached by the CDN. `contact` says what the contact form shows for
 * this request (from the address only: nothing personal, so every copy can be shared).
 */
export async function servePage(request: Request, page: SitePage, contact: (settings: WebSettings, url: URL) => ContactState = () => ({})): Promise<Response> {
  const template = readTemplate(page);
  if (!template) {
    console.error(`website page: the built page is missing (build/<out>/${page}.html); run the build`);
    return new Response("The website is being updated. Try again in a minute.", { status: 503, headers: { ...PAGE_HEADERS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "60" } });
  }
  let settings = DEFAULT_WEB_SETTINGS, cache = PAGE_CACHE;
  try {
    settings = (await getWebSettings(await db())).settings;
  } catch (err) {
    console.error("website page: settings not read, serving the defaults", err);
    cache = FALLBACK_CACHE;
  }
  const html = renderPage(template, settings, { token: pageToken(), ...contact(settings, new URL(request.url)) });
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": cache },
  });
}

export async function GET(request: Request): Promise<Response> {
  return servePage(request, "home");
}

export const HEAD = GET;
