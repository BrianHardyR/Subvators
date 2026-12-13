// POST /api/public/share-link {form} - an enumerator's own link to a form for both, to share with
// respondents (as a QR code on their phone, or by message). Answers through it count as shared by them.
// Needs the enumerator's phone token for that form.
import { db, one } from "../../_lib/db.js";
import { readToken } from "../../_lib/auth.js";
import { closedState, modeSql, usesLink } from "../../_lib/forms.js";
import { assignment } from "../../_lib/enumerators.js";
import { personalLink } from "../../_lib/links.js";
import { json, error, readJson } from "../../_lib/http.js";
import type { EnumeratorLink } from "../../../shared/api/public.js";

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 2_000);
  const formId = String(body.form || "");
  const t = readToken(request);
  if (!t || t.kind !== "enumerator" || t.f !== formId) return error(401, "Sign this phone in with your enumerator code again.");
  const c = await db();
  const form = await one<{ mode: string; status: string; closed_at: string | null; closes_at: string | null }>(c, `SELECT ${modeSql()} AS mode, status, closed_at, closes_at FROM forms WHERE id = ?`, [formId]);
  if (!form || form.status !== "published" || closedState(form).closed) return error(404, "This form isn't available.");
  if (!usesLink(form.mode)) return error(400, "Respondents can't fill in this form themselves, so there is no link to share.");
  const e = await assignment(c, String(t.e), formId);
  if (!e || !Number(e.assigned) || !Number(e.person_active)) return error(403, "This enumerator code has been withdrawn. Check with your supervisor.");
  const link = await personalLink(c, { form: formId, sharer: e.person_id ? "enumerator:" + e.person_id : "code:" + e.id, name: e.name, by: "enumerator:" + (e.person_id || e.id) });
  return json({ code: link.id, name: link.name } satisfies EnumeratorLink);
}
