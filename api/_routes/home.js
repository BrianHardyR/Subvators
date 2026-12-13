// GET /api/home?tz=<minutes> - everything Studio's Home tab shows, in one call (team):
// recent forms, live surveys in progress with their numbers, and what needs attention.
// tz is the browser's getTimezoneOffset(), so "today" means the team's own day.
import { db } from "../_lib/db.js";
import { applyRetention } from "../_lib/privacy.js";
import { requireUser } from "../_lib/auth.js";
import { json, error } from "../_lib/http.js";
import { closedState, modeSql, usesCodes } from "../_lib/forms.js";

const DAY = 86_400_000;
const QUIET_DAYS = 3;

export async function GET(request) {
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  await applyRetention(c); // at most once a day; deletes answers past the retention period, if one is set
  const tz = Math.max(-840, Math.min(840, Number(new URL(request.url).searchParams.get("tz")) || 0));
  const now = Date.now();
  // Midnight of the team's local day, as a UTC timestamp string comparable with stored ones.
  const localMidnight = Math.floor((now - tz * 60_000) / DAY) * DAY + tz * 60_000;
  const iso = (ms) => new Date(ms).toISOString();
  const weekStart = localMidnight - 6 * DAY;

  const forms = (await c.execute(`
    SELECT f.id, f.title, ${modeSql("f.")} AS mode, f.status, f.closed_at, f.closes_at,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id) AS latest,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id AND v.status = 'published') AS published,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS responses,
      (SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS last_answer,
      MAX(f.created_at,
        COALESCE((SELECT MAX(created_at) FROM form_versions v WHERE v.form_id = f.id), ''),
        COALESCE((SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0), '')) AS updated,
      (SELECT targets FROM form_settings s WHERE s.form_id = f.id) AS targets
    FROM forms f ORDER BY updated DESC`)).rows.map((r) => ({
    id: r.id, title: r.title, mode: r.mode, status: closedState(r).closed ? "closed" : r.status, closesAt: r.closes_at || null,
    latest: Number(r.latest), published: r.published == null ? null : Number(r.published),
    responses: Number(r.responses), lastAnswer: r.last_answer || null, updated: r.updated,
    target: (() => { try { const t = JSON.parse(r.targets || "null"); return t && t.total ? Number(t.total) : null; } catch { return null; } })(),
  }));

  // Answers per local day over the last 7 days, for live forms.
  const live = forms.filter((f) => f.published && f.status !== "closed");
  const days = new Map();
  if (live.length) {
    const rows = (await c.execute({
      sql: `SELECT form_id, received_at FROM responses WHERE is_test = 0 AND received_at >= ? AND form_id IN (${live.map(() => "?").join(",")})`,
      args: [iso(weekStart), ...live.map((f) => f.id)],
    })).rows;
    for (const r of rows) {
      const i = Math.floor((Date.parse(r.received_at) - weekStart) / DAY);
      if (i < 0 || i > 6) continue;
      if (!days.has(r.form_id)) days.set(r.form_id, [0, 0, 0, 0, 0, 0, 0]);
      days.get(r.form_id)[i]++;
    }
  }
  const inProgress = live.map((f) => {
    const week = days.get(f.id) || [0, 0, 0, 0, 0, 0, 0];
    return { id: f.id, title: f.title, mode: f.mode, responses: f.responses, target: f.target, today: week[6], week, lastAnswer: f.lastAnswer };
  });

  const attention = [];
  // Drafts waiting to be published, and AI translations nobody has checked.
  const latestDefs = (await c.execute(`
    SELECT v.form_id, v.version, v.definition FROM form_versions v
    WHERE v.version = (SELECT MAX(version) FROM form_versions x WHERE x.form_id = v.form_id)`)).rows;
  const defOf = new Map(latestDefs.map((r) => [r.form_id, r.definition]));
  for (const f of forms) {
    let def = null;
    try { def = JSON.parse(defOf.get(f.id) || "null"); } catch { /* skip */ }
    const names = (def && def.languageNames) || {};
    for (const l of (def && Array.isArray(def.needsCheck) ? def.needsCheck : [])) {
      attention.push({ kind: "translation", form: f.id, title: `Check the ${names[l] || l} translation`, sub: `Drafted by AI · ${f.title}` });
    }
    if (f.published == null) attention.push({ kind: "publish", form: f.id, title: `Publish “${f.title}”`, sub: "Draft, not live yet" });
    else if (f.latest > f.published) attention.push({ kind: "publish", form: f.id, title: `Publish version ${f.latest} of “${f.title}”`, sub: `Version ${f.published} is live` });
    if (f.published != null && !f.responses) attention.push({ kind: "empty", form: f.id, title: `No answers yet on “${f.title}”`, sub: usesCodes(f.mode) ? "Issue enumerator codes and share the link" : "Share the link" });
    if (f.target && f.responses >= f.target) attention.push({ kind: "target", form: f.id, title: `“${f.title}” reached its target`, sub: `${f.responses} of ${f.target} answers. Close it, or raise the target.` });
  }

  // Enumerators with a code who haven't sent anything for a few days.
  const quiet = (await c.execute({
    sql: `SELECT e.name, e.form_id, f.title, e.created_at,
            (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS last
          FROM enumerators e JOIN forms f ON f.id = e.form_id LEFT JOIN enumerator_people p ON p.id = e.person_id
          WHERE e.active = 1 AND (p.id IS NULL OR p.active = 1) AND e.created_at < ?`,
    args: [iso(now - QUIET_DAYS * DAY)],
  })).rows;
  for (const e of quiet) {
    const since = e.last ? Date.parse(e.last) : Date.parse(e.created_at);
    if (now - since < QUIET_DAYS * DAY) continue;
    const n = Math.floor((now - since) / DAY);
    attention.push({ kind: "quiet", form: e.form_id, title: e.last ? `${e.name} hasn't sent anything for ${n} days` : `${e.name} hasn't sent any answers yet`, sub: e.title });
  }

  if (user.role === "admin") {
    const pending = Number((await c.execute("SELECT COUNT(*) AS n FROM team_users WHERE must_reset = 1 AND disabled = 0 AND email <> 'breakglass'")).rows[0].n);
    if (pending) attention.push({ kind: "team", title: `${pending} team member${pending === 1 ? " hasn't" : "s haven't"} set a password yet`, sub: "They need the temporary password you gave them" });
  }

  const order = { translation: 0, quiet: 1, publish: 2, empty: 3, target: 4, team: 5 };
  attention.sort((a, b) => order[a.kind] - order[b.kind]);
  return json({ recent: forms.slice(0, 8), inProgress, attention }, 200, { "cache-control": "private, no-store" });
}
