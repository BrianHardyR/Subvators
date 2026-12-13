// GET /api/changes - a number per area that goes up whenever anything in it changes (team only).
// Open pages ask every few seconds while visible and refetch only the areas whose number moved, so new
// answers, edits by teammates and enumerator changes show up without reloading. Areas:
//   responses:<form>  answers to a form        forms        forms, versions and their settings
//   links:<form>      a form's tracked links   enumerators  the field team and assignments
//   themes:<form>     saved AI theme groupings team         team members      settings   privacy and retention
// It reads one small table, so asking often stays cheap.
import { db } from "../_lib/db.js";
import { requireUser } from "../_lib/auth.js";
import { json, error } from "../_lib/http.js";

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const rows = (await c.execute("SELECT key, v FROM app_changes")).rows;
  return json({ changes: Object.fromEntries(rows.map((r) => [r.key, Number(r.v)])) }, 200, { "cache-control": "private, no-store" });
}
