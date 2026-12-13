// POST /api/forms/delete {id}              - delete a whole form that has no real answers (team).
// POST /api/forms/delete {id, confirm: id} - delete a form with real answers: admins only, once it is closed,
//                                            with its link name typed to confirm. Removes the answers too.
// POST /api/forms/delete {id, version}     - discard an unpublished draft version of a form (team).
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { closedState } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 5_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const id = String(body.id || "");
  const form = (await c.execute({ sql: "SELECT id, status, closed_at, closes_at FROM forms WHERE id = ?", args: [id] })).rows[0];
  if (!form) return error(404, "No form with that id.");

  if (body.version != null) {
    const version = Number(body.version);
    const row = (await c.execute({ sql: "SELECT status FROM form_versions WHERE form_id = ? AND version = ?", args: [id, version] })).rows[0];
    if (!row) return error(404, "No such version.");
    if (row.status === "published") return error(409, "Published versions can't be discarded; answers may refer to them.");
    const others = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM form_versions WHERE form_id = ? AND version <> ?", args: [id, version] })).rows[0].n);
    if (!others) return error(409, "This is the form's only version. Delete the whole form instead.");
    await c.batch([
      { sql: "DELETE FROM responses WHERE form_id = ? AND version = ? AND is_test = 1", args: [id, version] },
      { sql: "DELETE FROM form_versions WHERE form_id = ? AND version = ?", args: [id, version] },
    ], "write");
    await logEvent(c, "info", "draft version discarded", { form: id, version, by: user.email });
    return json({ ok: true });
  }

  const real = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM responses WHERE form_id = ? AND is_test = 0", args: [id] })).rows[0].n);
  if (real) {
    const answers = `${real} real answer${real === 1 ? "" : "s"}`;
    if (user.role !== "admin") return error(403, `This form has ${answers}. Only an admin can delete it.`);
    if (form.status === "published" && !closedState(form).closed) return error(409, `This form is live with ${answers}. Close it first, then delete it.`);
    if (String(body.confirm || "") !== id) return error(400, `This deletes the form and its ${answers} for good. Type its link name, ${id}, to confirm.`);
  }
  await c.batch([
    // Everything worked out from the answers goes too: search entries and AI summaries (older summaries
    // weren't tagged with their form, so untagged ones are cleared; they are rebuilt when next asked for).
    { sql: "DELETE FROM search_index WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM ai_cache WHERE form_id = ? OR form_id IS NULL", args: [id] },
    { sql: "DELETE FROM responses WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM enumerators WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM share_links WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM form_settings WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM form_versions WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM forms WHERE id = ?", args: [id] },
  ], "write");
  await logEvent(c, "warn", "form deleted", { form: id, by: user.email, realAnswers: real });
  return json({ ok: true });
}
