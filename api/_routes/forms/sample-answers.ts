// POST /api/forms/sample-answers {id, version, count, clear} - add made-up TEST answers to try Insights (forms).
// They are flagged as test answers, so they never appear in real results. clear:true removes all test answers.
// A form holds at most MAX_TEST_ANSWERS test answers: a request that would pass it adds only what fits,
// and once it is full the test answers must be cleared first, so this can't be used to fill the database.
import { db, all, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { makeAnswers } from "../../_lib/sample-answers.js";
import { modeSql } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";
import type { FormDefinition } from "../../../shared/form.js";
import type { SampleAnswersReply, SampleAnswersCleared } from "../../../shared/api/insights.js";

export const MAX_TEST_ANSWERS = 3000;

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 5_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "forms" });
  const id = String(body.id || "");
  if (body.clear === true) {
    const res = await c.execute({ sql: "DELETE FROM responses WHERE form_id = ? AND is_test = 1", args: [id] });
    return json({ ok: true, removed: res.rowsAffected } satisfies SampleAnswersCleared);
  }
  type VersionRow = { version: number; definition: string };
  const versionRow = body.version
    ? await one<VersionRow>(c, "SELECT version, definition FROM form_versions WHERE form_id = ? AND version = ?", [id, Number(body.version)])
    : await one<VersionRow>(c, "SELECT version, definition FROM form_versions WHERE form_id = ? ORDER BY version DESC LIMIT 1", [id]);
  if (!versionRow) return error(404, "No form with that id.");
  const held = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM responses WHERE form_id = ? AND is_test = 1", [id]))?.n ?? 0);
  if (held >= MAX_TEST_ANSWERS) return error(409, `This form already has ${held} test answers, the most it can hold. Clear them before adding more.`);
  const count = Math.max(1, Math.min(1000, MAX_TEST_ANSWERS - held, Number(body.count) || 300));
  const def = JSON.parse(versionRow.definition) as FormDefinition;
  const list = makeAnswers(def, count);
  // Spread the made-up answers over who filled them in, the form's tracked links and a few towns,
  // so the "where answers came from" charts have something to show.
  const mode = (await one<{ mode: string }>(c, `SELECT ${modeSql()} AS mode FROM forms WHERE id = ?`, [id]))?.mode || def.mode;
  const links = (await all<{ id: string }>(c, "SELECT id FROM share_links WHERE form_id = ? AND active = 1", [id])).map((l) => l.id);
  const TOWNS: [city: string, region: string][] = [["Yumbe", "N"], ["Yumbe", "N"], ["Arua", "N"], ["Koboko", "N"], ["Kampala", "C"]];
  const stmts = list.map((r, i) => {
    const byEnum = mode === "interviewer" || (mode === "both" && i % 3 === 0);
    // Like real refusals, a made-up refusal keeps no location or times.
    const kept = r.consent, device = kept && (byEnum || i % 4 === 0);
    const [city, region] = TOWNS[i % TOWNS.length] ?? ["Yumbe", "N"];
    const link = !byEnum && links.length && i % 5 ? links[i % links.length] ?? null : null;
    return {
      sql: `INSERT INTO responses (uid, form_id, version, lang, started_at, finished_at, complete, consent, lat, lng, answers, is_test,
              link_id, filled_by, geo_source, country, region, city)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO NOTHING`,
      args: [r.uid, id, Number(versionRow.version), def.languages[0] ?? "en", kept ? r.started : null, kept ? r.finished : null, r.complete && r.consent ? 1 : 0, r.consent ? 1 : 0,
        device ? r.lat : null, device ? r.lng : null, JSON.stringify(r.consent ? r.answers : {}),
        link, byEnum ? "enumerator" : "respondent", device ? "device" : kept ? "network" : null, kept ? "UG" : null, kept ? region : null, kept ? city : null],
    };
  });
  for (let i = 0; i < stmts.length; i += 200) await c.batch(stmts.slice(i, i + 200), "write");
  await logEvent(c, "info", "sample test answers added", { form: id, count, by: user.email });
  return json({ ok: true, added: count, version: Number(versionRow.version) } satisfies SampleAnswersReply);
}
