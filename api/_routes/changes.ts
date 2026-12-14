// GET /api/changes - a number per area that goes up whenever anything in it changes (any signed-in member: they are only numbers).
// Open pages ask every few seconds while visible and refetch only the areas whose number moved, so new
// answers, edits by teammates and enumerator changes show up without reloading. Areas:
//   responses:<form>  answers to a form        forms        forms, versions and their settings
//   links:<form>      a form's tracked links   enumerators  the field team and assignments
//   themes:<form>     saved AI theme groupings team         team members      settings   privacy, retention, website
//   enquiries         enquiries from the website's contact form, their notes and history
// It reads one small table, so asking often stays cheap.
import { requireUser } from "../_lib/auth.js";
import { all, db } from "../_lib/db.js";
import { json } from "../_lib/http.js";
import type { Changes } from "../../shared/api/changes.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c);
  const rows = await all<{ key: string; v: number }>(c, "SELECT key, v FROM app_changes");
  return json({ changes: Object.fromEntries(rows.map((r) => [r.key, Number(r.v)])) } satisfies Changes, 200, { "cache-control": "private, no-store" });
}
