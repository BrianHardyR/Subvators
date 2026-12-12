// POST /api/forms/delete {id}            - delete a whole form that has no real answers (team).
// POST /api/forms/delete {id, version}   - discard an unpublished draft version of a form (team).
// Forms with real answers can't be deleted, so field data is never lost by accident.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 5_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const id = String(body.id || "");
  const form = (await c.execute({ sql: "SELECT id FROM forms WHERE id = ?", args: [id] })).rows[0];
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
  if (real) return error(409, `This form has ${real} real answer${real === 1 ? "" : "s"}, so it can't be deleted.`);
  await c.batch([
    { sql: "DELETE FROM responses WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM enumerators WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM form_settings WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM form_versions WHERE form_id = ?", args: [id] },
    { sql: "DELETE FROM forms WHERE id = ?", args: [id] },
  ], "write");
  await logEvent(c, "warn", "form deleted", { form: id, by: user.email });
  return json({ ok: true });
}
