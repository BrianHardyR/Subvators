// GET /api/website/page - the public homepage with the web settings filled in. vercel.json rewrites "/"
// here; see api/_lib/website.ts for how it works and why it is cached by Vercel's CDN.
// Reads no cookies and sets none, so one cached copy serves everyone. If the settings can't be read, the
// page is served with the defaults (what app/index.html says), cached only briefly.
// The contact form gets a token saying when this copy was made (formToken); "/?sent=1" (where a form sent
// without JavaScript comes back to) shows the thank-you instead of the form. Neither holds anything personal.
import { db } from "../../_lib/db.js";
import { formToken } from "../../_lib/auth.js";
import { FALLBACK_CACHE, PAGE_CACHE, PAGE_HEADERS, getWebSettings, readTemplate, renderHome } from "../../_lib/website.js";
import { DEFAULT_WEB_SETTINGS } from "../../../shared/web-settings.js";

/** A form token for a page made now, or "" when tokens can't be made (no SESSION_SECRET): sending then says to try later. */
export function pageToken(): string {
  try { return formToken(); } catch (err) { console.error("website page: no contact form token", err); return ""; }
}

export async function GET(request: Request): Promise<Response> {
  const template = readTemplate();
  if (!template) {
    console.error("website page: the built homepage is missing (build/<out>/home.html); run the build");
    return new Response("The website is being updated. Try again in a minute.", { status: 503, headers: { ...PAGE_HEADERS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "60" } });
  }
  let settings = DEFAULT_WEB_SETTINGS, cache = PAGE_CACHE;
  try {
    settings = (await getWebSettings(await db())).settings;
  } catch (err) {
    console.error("website page: settings not read, serving the defaults", err);
    cache = FALLBACK_CACHE;
  }
  const sent = new URL(request.url).searchParams.get("sent") === "1";
  const html = renderHome(template, settings, { token: pageToken(), sent });
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": cache },
  });
}

export const HEAD = GET;
