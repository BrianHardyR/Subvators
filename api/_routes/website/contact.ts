// GET  /api/website/contact - the contact page ("/contact"; vercel.json rewrites it here), filled in and cached
// like the homepage (api/_routes/website/page.ts, api/_lib/website.ts). It holds the contact form, or the
// contact email and social links while the form is switched off, so links to it never break.
// The form gets a token saying when this copy was made (formToken); "?sent=1" (where a form sent without
// JavaScript comes back to) shows the thank-you instead of the form; "?from=<slot>" (set on the buttons that
// lead here, see FROM_SLOTS) fills the hidden "via" field with that button's words. None of these hold
// anything personal, and only known values change the page, so every cached copy can be shared.
// POST /api/website/contact - the form sent without JavaScript posts to "/contact" itself (rewritten here), so
// a refusal re-renders the page under the website's own headers rather than the API's strict ones. It is the
// same handler as POST /api/public/contact, which the site's script uses.
import { servePage } from "./page.js";
import { POST as send } from "../public/contact.js";
import { viaFor } from "../../_lib/website.js";

export async function GET(request: Request): Promise<Response> {
  return servePage(request, "contact", (settings, url) => {
    const via = viaFor(settings, url.searchParams.get("from"));
    return { sent: url.searchParams.get("sent") === "1", ...(via ? { values: { via } } : {}) };
  });
}

export const HEAD = GET;
export const POST = send;
