// GET /api/website/page - the public homepage with the web settings filled in. vercel.json rewrites "/"
// here; see api/_lib/website.ts for how it works and why it is cached by Vercel's CDN.
// Reads no cookies and sets none, so one cached copy serves everyone. If the settings can't be read, the
// page is served as built (the defaults written into app/index.html), cached only briefly.
import { db } from "../../_lib/db.js";
import { FALLBACK_CACHE, PAGE_CACHE, PAGE_HEADERS, getWebSettings, readTemplate, renderHome } from "../../_lib/website.js";

export async function GET(request: Request): Promise<Response> {
  const template = readTemplate();
  if (!template) {
    console.error("website page: the built homepage is missing (build/<out>/home.html); run the build");
    return new Response("The website is being updated. Try again in a minute.", { status: 503, headers: { ...PAGE_HEADERS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "60" } });
  }
  let html = template, cache = PAGE_CACHE;
  try {
    html = renderHome(template, (await getWebSettings(await db())).settings);
  } catch (err) {
    console.error("website page: settings not read, serving the defaults", err);
    cache = FALLBACK_CACHE;
  }
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": cache },
  });
}

export const HEAD = GET;
