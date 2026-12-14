// GET /api/public/form?id=...                - the published form, for respondents' phones (no sign-in)
// GET /api/public/form?id=...&preview=N      - a draft version, for signed-in team members testing it (the "forms" scope)
import { db, one } from "../../_lib/db.js";
import { readSession } from "../../_lib/auth.js";
import { can } from "../../../shared/scopes.js";
import { publicDefinition, closedState } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";
import { publicPrivacy } from "../../_lib/privacy.js";
import type { FormDefinition } from "../../../shared/form.js";
import type { PublicFormClosed, PublicFormReply } from "../../../shared/api/public.js";

type VersionRow = { version: number; definition: string };

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const preview = Number(url.searchParams.get("preview")) || 0;
  const c = await db();
  let row: VersionRow | undefined, closesAt: string | null = null;
  if (preview) {
    const user = await readSession(request, c);
    if (!user || user.mustReset) return error(401, "Sign in to Studio to preview drafts.");
    if (!can(user, "forms")) return error(403, "Only people who work on forms can preview drafts.");
    row = await one<VersionRow>(c, "SELECT version, definition FROM form_versions WHERE form_id = ? AND version = ?", [id, preview]);
  } else {
    const f = await one<{ status: string; closed_at: string | null; closes_at: string | null }>(c, "SELECT status, closed_at, closes_at FROM forms WHERE id = ?", [id]);
    // A closed form says only that it has closed: its title and who fills it in are not given to anyone with the id.
    if (f && closedState(f).closed) return json({ error: "This survey has closed. Thank you for your interest.", closed: true } satisfies PublicFormClosed, 410);
    closesAt = (f && f.closes_at) || null; // phones stop starting interviews after this, even with no signal
    row = await one<VersionRow>(c, `SELECT v.version, v.definition FROM form_versions v JOIN forms f ON f.id = v.form_id
      WHERE v.form_id = ? AND v.status = 'published' AND f.status = 'published' ORDER BY v.version DESC LIMIT 1`, [id]);
  }
  if (!row) return error(404, "This form isn't available.");
  return json({ form: publicDefinition(JSON.parse(row.definition) as FormDefinition, Number(row.version)), preview: Boolean(preview), closesAt, privacy: await publicPrivacy(c) } satisfies PublicFormReply);
}
