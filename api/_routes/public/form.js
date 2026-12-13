// GET /api/public/form?id=...                - the published form, for respondents' phones (no sign-in)
// GET /api/public/form?id=...&preview=N      - a draft version, for signed-in team members testing it
import { db } from "../../_lib/db.js";
import { readSession } from "../../_lib/auth.js";
import { publicDefinition, closedState, modeSql } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";
import { publicPrivacy } from "../../_lib/privacy.js";

export async function GET(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const preview = Number(url.searchParams.get("preview")) || 0;
  const c = await db();
  let row, closesAt = null;
  if (preview) {
    const user = await readSession(request, c);
    if (!user || user.mustReset) return error(401, "Sign in to Studio to preview drafts.");
    row = (await c.execute({ sql: "SELECT version, definition FROM form_versions WHERE form_id = ? AND version = ?", args: [id, preview] })).rows[0];
  } else {
    const f = (await c.execute({ sql: `SELECT title, ${modeSql()} AS mode, status, closed_at, closes_at FROM forms WHERE id = ?`, args: [id] })).rows[0];
    if (closedState(f).closed) return json({ error: "This survey has closed. Thank you for your interest.", closed: true, title: f.title, mode: f.mode }, 410);
    closesAt = (f && f.closes_at) || null; // phones stop starting interviews after this, even with no signal
    row = (await c.execute({ sql: `SELECT v.version, v.definition FROM form_versions v JOIN forms f ON f.id = v.form_id
      WHERE v.form_id = ? AND v.status = 'published' AND f.status = 'published' ORDER BY v.version DESC LIMIT 1`, args: [id] })).rows[0];
  }
  if (!row) return error(404, "This form isn't available.");
  return json({ form: publicDefinition(JSON.parse(row.definition), Number(row.version)), preview: Boolean(preview), closesAt, privacy: await publicPrivacy(c) });
}
