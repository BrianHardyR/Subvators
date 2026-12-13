// POST /api/forms/sample-answers {id, version, count, clear} - add made-up TEST answers to try Insights (team).
// They are flagged as test answers, so they never appear in real results. clear:true removes all test answers.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { makeAnswers } from "../../_lib/sample-answers.js";
import { modeSql } from "../../_lib/forms.js";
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
  // Spread the made-up answers over who filled them in, the form's tracked links and a few towns,
  // so the "where answers came from" charts have something to show.
  const mode = ((await c.execute({ sql: `SELECT ${modeSql()} AS mode FROM forms WHERE id = ?`, args: [id] })).rows[0] || {}).mode || def.mode;
  const links = (await c.execute({ sql: "SELECT id FROM share_links WHERE form_id = ? AND active = 1", args: [id] })).rows.map((l) => l.id);
  const TOWNS = [["Yumbe", "N"], ["Yumbe", "N"], ["Arua", "N"], ["Koboko", "N"], ["Kampala", "C"]];
  const stmts = list.map((r, i) => {
    const byEnum = mode === "interviewer" || (mode === "both" && i % 3 === 0);
    const device = byEnum || i % 4 === 0;
    const [city, region] = TOWNS[i % TOWNS.length];
    const link = !byEnum && links.length && i % 5 ? links[i % links.length] : null;
    return {
      sql: `INSERT INTO responses (uid, form_id, version, lang, started_at, finished_at, complete, consent, lat, lng, answers, is_test,
              link_id, filled_by, geo_source, country, region, city)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'UG', ?, ?) ON CONFLICT(uid) DO NOTHING`,
      args: [r.uid, id, Number(versionRow.version), def.languages[0], r.started, r.finished, r.complete && r.consent ? 1 : 0, r.consent ? 1 : 0,
        device ? r.lat : null, device ? r.lng : null, JSON.stringify(r.consent ? r.answers : {}),
        link, byEnum ? "enumerator" : "respondent", device ? "device" : "network", region, city],
    };
  });
  for (let i = 0; i < stmts.length; i += 200) await c.batch(stmts.slice(i, i + 200), "write");
  await logEvent(c, "info", "sample test answers added", { form: id, count, by: user.email });
  return json({ ok: true, added: count, version: Number(versionRow.version) });
}
