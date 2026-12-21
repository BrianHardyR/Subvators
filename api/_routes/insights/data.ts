// GET /api/insights/data?form=...&version=N|all&test=1 - everything the Insights dashboard needs (results).
// See api/_lib/insights-data.ts for what it holds.
import { db } from "../../_lib/db.js";
import { applyRetention } from "../../_lib/privacy.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error } from "../../_lib/http.js";
import { loadInsights } from "../../_lib/insights-data.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "results" });
  await applyRetention(c); // at most once a day; deletes answers past the retention period, if one is set
  const url = new URL(request.url);
  const data = await loadInsights(c, url.searchParams.get("form") || "", url.searchParams.get("test") === "1" ? 1 : 0, url.searchParams.get("version"));
  if (data === "no form") return error(404, "No form with that id.");
  if (data === "no version") return error(404, "No such version.");
  return json(data, 200, { "cache-control": "private, no-store" });
}
