// GET /api/insights/data?form=...&version=N|all&test=1 - everything the Insights dashboard needs (results):
// the form, its versions, the answers (consented answers only; refusals are counted, not sent), enumerators
// and sample targets. Answers carry no names; locations are already rounded to about 100 m.
import { db, all, one } from "../../_lib/db.js";
import { applyRetention } from "../../_lib/privacy.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error } from "../../_lib/http.js";
import { scoreMin, scoreMax, modeSql } from "../../_lib/forms.js";
import type { FormDefinition, Mode } from "../../../shared/form.js";
import type { AiThemesReply } from "../../../shared/api/ai.js";
import type { AnalysisValues, FilledBy, GeoSource, InsightsData, SampleTargets, SavedModel } from "../../../shared/api/insights.js";

type ResponseDbRow = {
  uid: string; version: number; lang: string; enumerator_id: string | null; started_at: string | null; finished_at: string | null;
  received_at: string; complete: number; lat: number | null; lng: number | null; answers: string;
  link_id: string | null; filled_by: FilledBy | null; geo_source: GeoSource | null; country: string | null; region: string | null; city: string | null;
};

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "results" });
  await applyRetention(c); // at most once a day; deletes answers past the retention period, if one is set
  const url = new URL(request.url);
  const formId = url.searchParams.get("form") || "";
  const test = url.searchParams.get("test") === "1" ? 1 : 0;
  const form = await one<{ id: string; title: string; mode: Mode; status: string }>(c, `SELECT id, title, ${modeSql()} AS mode, status FROM forms WHERE id = ?`, [formId]);
  if (!form) return error(404, "No form with that id.");

  const versions = (await all<{ version: number; status: string; n: number }>(c, `SELECT v.version, v.status,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = v.form_id AND r.version = v.version AND r.is_test = ?) AS n
    FROM form_versions v WHERE v.form_id = ? ORDER BY v.version`, [test, formId])).map((v) => ({ version: Number(v.version), status: v.status, responses: Number(v.n) }));
  const published = versions.filter((v) => v.status === "published").map((v) => v.version);
  const latest = versions.at(-1)?.version ?? 1;
  const param = url.searchParams.get("version");
  const allVersions = param === "all";
  // Default: the newest version that has answers, else the newest published, else the newest.
  const withAnswers = versions.filter((v) => v.responses > 0).map((v) => v.version);
  const version = allVersions ? (published.at(-1) || latest) : Number(param) || withAnswers.at(-1) || published.at(-1) || latest;
  const defRow = await one<{ definition: string }>(c, "SELECT definition FROM form_versions WHERE form_id = ? AND version = ?", [formId, version]);
  if (!defRow) return error(404, "No such version.");

  const where = allVersions ? "form_id = ? AND is_test = ?" : "form_id = ? AND is_test = ? AND version = ?";
  const args = allVersions ? [formId, test] : [formId, test, version];
  const counts = await one<{ total: number; refused: number | null; complete: number | null }>(c, `SELECT COUNT(*) AS total, SUM(consent = 0) AS refused, SUM(consent = 1 AND complete = 1) AS complete FROM responses WHERE ${where}`, args);
  const rows = await all<ResponseDbRow>(c, `SELECT uid, version, lang, enumerator_id, started_at, finished_at, received_at, complete, lat, lng, answers,
      link_id, filled_by, geo_source, country, region, city
    FROM responses WHERE ${where} AND consent = 1 ORDER BY received_at`, args);
  const enumerators = await all<{ id: string; name: string; active: number; n: number; last: string | null }>(c, `SELECT e.id, e.name, e.active,
      (SELECT COUNT(*) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS n,
      (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS last
    FROM enumerators e WHERE e.form_id = ? ORDER BY e.name`, [formId]);
  const names = new Map(enumerators.map((e) => [e.id, e.name]));
  const linkNames = new Map((await all<{ id: string; name: string }>(c, "SELECT id, name FROM share_links WHERE form_id = ?", [formId])).map((l) => [l.id, l.name]));
  const settings = await one<{ targets: string | null; models: string | null; analysis: string | null }>(c, "SELECT targets, models, analysis FROM form_settings WHERE form_id = ?", [formId]);
  // AI theme groupings saved for these answers (this version or "all", test or real), by question.
  const scope = allVersions ? "all" : String(version);
  const themes: Record<string, AiThemesReply> = {};
  for (const r of await all<{ key: string; result: string }>(c, "SELECT key, result FROM ai_cache WHERE kind = 'themes-saved' AND form_id = ?", [formId])) {
    const [, , key, t, v] = String(r.key).split("|");
    if (key && Number(t) === test && v === scope) { try { themes[key] = JSON.parse(r.result) as AiThemesReply; } catch { /* skip a damaged row */ } }
  }

  // With all versions together, a rating whose range changed between versions (say 1 to 5, then 0 to 10)
  // can't be read as one scale: list each version's range so the dashboard can say so.
  const ratingRanges: InsightsData["ratingRanges"] = {};
  if (allVersions && versions.length > 1) {
    const seen: InsightsData["ratingRanges"] = {};
    for (const v of await all<{ version: number; definition: string }>(c, "SELECT version, definition FROM form_versions WHERE form_id = ? ORDER BY version", [formId])) {
      let d: FormDefinition; try { d = JSON.parse(v.definition) as FormDefinition; } catch { continue; }
      for (const q of d.questions || []) if (q.type === "score") (seen[q.id] ||= {})[Number(v.version)] = [scoreMin(q), scoreMax(q)];
    }
    for (const [id, byV] of Object.entries(seen)) if (new Set(Object.values(byV).map(String)).size > 1) ratingRanges[id] = byV;
  }

  return json({
    ratingRanges,
    form: { id: form.id, title: form.title, mode: form.mode, status: form.status },
    definition: JSON.parse(defRow.definition) as FormDefinition,
    version, allVersions, versions, test: Boolean(test),
    counts: { total: Number(counts?.total ?? 0), refused: Number(counts?.refused || 0), complete: Number(counts?.complete || 0) },
    responses: rows.map((r) => ({
      uid: r.uid, v: Number(r.version), lang: r.lang, e: r.enumerator_id ? names.get(r.enumerator_id) || "Withdrawn code" : null,
      started: r.started_at, finished: r.finished_at, received: r.received_at, complete: Boolean(Number(r.complete)),
      lat: r.lat == null ? null : Number(r.lat), lng: r.lng == null ? null : Number(r.lng), a: JSON.parse(r.answers) as InsightsData["responses"][number]["a"],
      // Which tracked link (null: the main link), who filled it in, and roughly where it was sent from.
      l: r.link_id ? linkNames.get(r.link_id) || null : null,
      by: r.filled_by || (r.enumerator_id ? "enumerator" : form.mode === "self" ? "respondent" : null),
      geo: r.geo_source || (r.lat != null ? "device" : null),
      place: r.country || r.region || r.city ? { country: r.country, region: r.region, city: r.city } : null,
    })),
    links: [...linkNames.values()],
    enumerators: enumerators.map((e) => ({ name: e.name, active: Boolean(Number(e.active)), responses: Number(e.n), last: e.last })),
    targets: settings?.targets ? JSON.parse(settings.targets) as SampleTargets : null,
    models: settings?.models ? JSON.parse(settings.models) as SavedModel[] : [],
    analysis: settings?.analysis ? JSON.parse(settings.analysis) as AnalysisValues : null,
    themes,
  } satisfies InsightsData, 200, { "cache-control": "private, no-store" });
}
