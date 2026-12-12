// POST /api/forms/sample-answers {id, version, count, clear} - add made-up TEST answers to try Insights (team).
// They are flagged as test answers, so they never appear in real results. clear:true removes all test answers.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { makeAnswers } from "../../_lib/sample-answers.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 5_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const id = String(body.id || "");
  if (body.clear === true) {
    const res = await c.execute({ sql: "DELETE FROM responses WHERE form_id = ? AND is_test = 1", args: [id] });
    return json({ ok: true, removed: res.rowsAffected });
  }
  const versionRow = body.version
    ? (await c.execute({ sql: "SELECT version, definition FROM form_versions WHERE form_id = ? AND version = ?", args: [id, Number(body.version)] })).rows[0]
    : (await c.execute({ sql: "SELECT version, definition FROM form_versions WHERE form_id = ? ORDER BY version DESC LIMIT 1", args: [id] })).rows[0];
  if (!versionRow) return error(404, "No form with that id.");
  const count = Math.max(1, Math.min(1000, Number(body.count) || 300));
  const def = JSON.parse(versionRow.definition);
  const list = makeAnswers(def, count);
  const stmts = list.map((r) => ({
    sql: `INSERT INTO responses (uid, form_id, version, lang, started_at, finished_at, complete, consent, lat, lng, answers, is_test)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT(uid) DO NOTHING`,
    args: [r.uid, id, Number(versionRow.version), def.languages[0], r.started, r.finished, r.complete && r.consent ? 1 : 0, r.consent ? 1 : 0,
      def.mode === "interviewer" ? r.lat : null, def.mode === "interviewer" ? r.lng : null, JSON.stringify(r.consent ? r.answers : {})],
  }));
  for (let i = 0; i < stmts.length; i += 200) await c.batch(stmts.slice(i, i + 200), "write");
  await logEvent(c, "info", "sample test answers added", { form: id, count, by: user.email });
  return json({ ok: true, added: count, version: Number(versionRow.version) });
}
