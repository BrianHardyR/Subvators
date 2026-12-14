// The one Vercel function for every /api/* address. Vercel's Hobby plan allows 12 functions per
// deployment, so the handlers live in api/_routes (folders starting with "_" are not functions)
// and vercel.json sends /api/<path> here as ?__path=<path>.
import { answerErrors, error, type Handler } from "./_lib/http.js";
import * as health from "./_routes/health.js";
import * as home from "./_routes/home.js";
import * as aiStatus from "./_routes/ai/status.js";
import * as aiDraft from "./_routes/ai/draft.js";
import * as aiQuestion from "./_routes/ai/question.js";
import * as aiTranslate from "./_routes/ai/translate.js";
import * as aiThemes from "./_routes/ai/themes.js";
import * as aiExplain from "./_routes/ai/explain.js";
import * as login from "./_routes/auth/login.js";
import * as logout from "./_routes/auth/logout.js";
import * as me from "./_routes/auth/me.js";
import * as password from "./_routes/auth/password.js";
import * as forms from "./_routes/forms/index.js";
import * as formGet from "./_routes/forms/get.js";
import * as formPublish from "./_routes/forms/publish.js";
import * as formDelete from "./_routes/forms/delete.js";
import * as formClose from "./_routes/forms/close.js";
import * as formSample from "./_routes/forms/sample-answers.js";
import * as enumerators from "./_routes/forms/enumerators.js";
import * as shareLinks from "./_routes/forms/links.js";
import * as fieldTeam from "./_routes/enumerators.js";
import * as changes from "./_routes/changes.js";
import * as publicShare from "./_routes/public/share-link.js";
import * as publicForm from "./_routes/public/form.js";
import * as publicEnumerator from "./_routes/public/enumerator.js";
import * as publicSubmit from "./_routes/public/submit.js";
import * as publicOpen from "./_routes/public/open.js";
import * as publicContact from "./_routes/public/contact.js";
import * as insightsData from "./_routes/insights/data.js";
import * as insightsTargets from "./_routes/insights/targets.js";
import * as insightsModels from "./_routes/insights/models.js";
import * as insightsAnalysis from "./_routes/insights/analysis.js";
import * as team from "./_routes/team/index.js";
import * as teamUpdate from "./_routes/team/update.js";
import * as teamBackup from "./_routes/team/backup.js";
import * as teamPrivacy from "./_routes/team/privacy.js";
import * as websiteSettings from "./_routes/website/settings.js";
import * as websitePage from "./_routes/website/page.js";
import * as websiteContact from "./_routes/website/contact.js";
import * as enquiries from "./_routes/enquiries/index.js";
import * as enquiryGet from "./_routes/enquiries/get.js";
import * as enquiryUpdate from "./_routes/enquiries/update.js";
import * as enquiryDelete from "./_routes/enquiries/delete.js";
import * as enquiryExport from "./_routes/enquiries/export.js";
import * as enquiryDashboard from "./_routes/enquiries/dashboard.js";

type Route = Partial<Record<"GET" | "POST" | "HEAD", Handler>>;

const ROUTES: Record<string, Route> = {
  "health": health,
  "home": home,
  "ai/status": aiStatus,
  "ai/draft": aiDraft,
  "ai/question": aiQuestion,
  "ai/translate": aiTranslate,
  "ai/themes": aiThemes,
  "ai/explain": aiExplain,
  "auth/login": login,
  "auth/logout": logout,
  "auth/me": me,
  "auth/password": password,
  "forms": forms,
  "forms/get": formGet,
  "forms/publish": formPublish,
  "forms/delete": formDelete,
  "forms/close": formClose,
  "forms/sample-answers": formSample,
  "forms/enumerators": enumerators,
  "forms/links": shareLinks,
  enumerators: fieldTeam,
  changes,
  "public/share-link": publicShare,
  "public/form": publicForm,
  "public/enumerator": publicEnumerator,
  "public/submit": publicSubmit,
  "public/open": publicOpen,
  // The website's contact form (a plain form post, or the site's script).
  "public/contact": publicContact,
  "insights/data": insightsData,
  "insights/targets": insightsTargets,
  "insights/models": insightsModels,
  "insights/analysis": insightsAnalysis,
  "team": team,
  "team/update": teamUpdate,
  "team/backup": teamBackup,
  "team/privacy": teamPrivacy,
  "website/settings": websiteSettings,
  // The public homepage: vercel.json rewrites "/" here.
  "website/page": websitePage,
  // The contact page: vercel.json rewrites "/contact" here.
  "website/contact": websiteContact,
  "enquiries": enquiries,
  "enquiries/get": enquiryGet,
  "enquiries/update": enquiryUpdate,
  "enquiries/delete": enquiryDelete,
  "enquiries/export": enquiryExport,
  "enquiries/dashboard": enquiryDashboard,
};

export function routeFor(request: Request): Route | null {
  const url = new URL(request.url);
  const path = (url.searchParams.get("__path") ?? url.pathname.replace(/^\/api\/?/, "")).replace(/^\/+|\/+$/g, "");
  return ROUTES[path] || null;
}

// Changes may only come from our own pages: a POST sent by another site's page is refused, on top of
// the SameSite cookie. Requests without these headers (phones' background sync, tests) are allowed.
export function crossSite(request: Request): boolean {
  if (request.method !== "POST") return false;
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return origin === "null";
  try { return new URL(origin).host !== new URL(request.url).host; } catch { return true; }
}

async function handle(request: Request): Promise<Response> {
  if (crossSite(request)) return error(403, "Requests from other sites aren't accepted.");
  const mod = routeFor(request);
  if (!mod) return error(404, "Not found.");
  // HEAD only where a route answers it (the homepage, for link checkers and crawlers).
  const handler = request.method === "GET" || request.method === "POST" || request.method === "HEAD" ? mod[request.method] : undefined;
  if (!handler) return Response.json({ error: "Method not allowed." }, { status: 405, headers: { allow: Object.keys(mod).join(", ") } });
  return handler(request);
}

// Handlers throw HttpError for answers like "Please sign in." or "Request too large."
export const GET = answerErrors(handle);
export const POST = GET;
export const HEAD = GET;
