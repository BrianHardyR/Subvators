// GET /api/home?tz=<minutes> - everything Studio's Home tab shows, in one call (team):
// recent forms, live surveys in progress with their numbers, and what needs attention.
// tz is the browser's getTimezoneOffset(), so "today" means the team's own day.
// Any signed-in member may ask, but each part is there only for those whose scopes cover it: recent forms
// and the reminders about forms need "forms"; live surveys and their answer counts need "forms" or
// "results"; the reminder about members' passwords needs "team"; new enquiries and overdue follow-ups need
// "enquiries" (and are left out otherwise). Someone with none of these gets empty lists.
import { all, db, one } from "../_lib/db.js";
import { applyRetention } from "../_lib/privacy.js";
import { requireUser } from "../_lib/auth.js";
import { can } from "../../shared/scopes.js";
import { json } from "../_lib/http.js";
import { closedState, modeSql, usesCodes } from "../_lib/forms.js";
import type { Mode } from "../../shared/form.js";
import type { Attention, AttentionKind, HomeEnquiries, HomeForm, HomeReply, InProgress } from "../../shared/api/home.js";

const DAY = 86_400_000;
const QUIET_DAYS = 3;

type FormRow = {
  id: string; title: string; mode: Mode; status: "draft" | "published" | "closed"; closed_at: string | null; closes_at: string | null;
  latest: number | null; published: number | null; responses: number; last_answer: string | null; updated: string; targets: string | null;
};

// The total in a form's saved targets, if it has one.
function targetTotal(targets: string | null): number | null {
  try {
    const t: unknown = JSON.parse(targets || "null");
    return t && typeof t === "object" && "total" in t && t.total ? Number(t.total) : null;
  } catch { return null; }
}

// Read loosely: an older or damaged definition must not stop Home from loading.
type LooseDefinition = { languageNames?: Record<string, string>; needsCheck?: unknown };
function looseDefinition(text: string | undefined): LooseDefinition | null {
  try {
    const def: unknown = JSON.parse(text || "null");
    return def && typeof def === "object" ? (def as LooseDefinition) : null;
  } catch { return null; }
}

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c);
  const seesForms = can(user, "forms"), seesLive = can(user, ["forms", "results"]);
  await applyRetention(c); // at most once a day; deletes answers past the retention period, if one is set
  const tz = Math.max(-840, Math.min(840, Number(new URL(request.url).searchParams.get("tz")) || 0));
  const now = Date.now();
  // Midnight of the team's local day, as a UTC timestamp string comparable with stored ones.
  const localMidnight = Math.floor((now - tz * 60_000) / DAY) * DAY + tz * 60_000;
  const iso = (ms: number): string => new Date(ms).toISOString();
  const weekStart = localMidnight - 6 * DAY;

  const forms: HomeForm[] = !seesLive ? [] : (await all<FormRow>(c, `
    SELECT f.id, f.title, ${modeSql("f.")} AS mode, f.status, f.closed_at, f.closes_at,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id) AS latest,
      (SELECT MAX(version) FROM form_versions v WHERE v.form_id = f.id AND v.status = 'published') AS published,
      (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS responses,
      (SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0) AS last_answer,
      MAX(f.created_at,
        COALESCE((SELECT MAX(created_at) FROM form_versions v WHERE v.form_id = f.id), ''),
        COALESCE((SELECT MAX(received_at) FROM responses r WHERE r.form_id = f.id AND r.is_test = 0), '')) AS updated,
      (SELECT targets FROM form_settings s WHERE s.form_id = f.id) AS targets
    FROM forms f ORDER BY updated DESC`)).map((r) => ({
    id: r.id, title: r.title, mode: r.mode, status: closedState(r).closed ? "closed" : r.status, closesAt: r.closes_at || null,
    latest: Number(r.latest), published: r.published == null ? null : Number(r.published),
    responses: Number(r.responses), lastAnswer: r.last_answer || null, updated: r.updated,
    target: targetTotal(r.targets),
  }));

  // Answers per local day over the last 7 days, for live forms.
  const live = forms.filter((f) => f.published && f.status !== "closed");
  const days = new Map<string, number[]>();
  if (live.length) {
    const rows = await all<{ form_id: string; received_at: string }>(c,
      `SELECT form_id, received_at FROM responses WHERE is_test = 0 AND received_at >= ? AND form_id IN (${live.map(() => "?").join(",")})`,
      [iso(weekStart), ...live.map((f) => f.id)]);
    for (const r of rows) {
      const i = Math.floor((Date.parse(r.received_at) - weekStart) / DAY);
      if (i < 0 || i > 6) continue;
      let week = days.get(r.form_id);
      if (!week) days.set(r.form_id, (week = [0, 0, 0, 0, 0, 0, 0]));
      week[i] = (week[i] ?? 0) + 1;
    }
  }
  const inProgress: InProgress[] = live.map((f) => {
    const week = days.get(f.id) || [0, 0, 0, 0, 0, 0, 0];
    return { id: f.id, title: f.title, mode: f.mode, responses: f.responses, target: f.target, today: week[6] ?? 0, week, lastAnswer: f.lastAnswer };
  });

  const attention: Attention[] = [];
  // Drafts waiting to be published, and AI translations nobody has checked.
  const latestDefs = !seesForms ? [] : await all<{ form_id: string; version: number; definition: string }>(c, `
    SELECT v.form_id, v.version, v.definition FROM form_versions v
    WHERE v.version = (SELECT MAX(version) FROM form_versions x WHERE x.form_id = v.form_id)`);
  const defOf = new Map(latestDefs.map((r) => [r.form_id, r.definition]));
  for (const f of seesForms ? forms : []) {
    const def = looseDefinition(defOf.get(f.id));
    const names = def?.languageNames || {};
    const unchecked: unknown[] = Array.isArray(def?.needsCheck) ? def.needsCheck : [];
    for (const raw of unchecked) {
      const l = String(raw);
      attention.push({ kind: "translation", form: f.id, title: `Check the ${names[l] || l} translation`, sub: `Drafted by AI · ${f.title}` });
    }
    if (f.published == null) attention.push({ kind: "publish", form: f.id, title: `Publish “${f.title}”`, sub: "Draft, not live yet" });
    else if (f.latest > f.published) attention.push({ kind: "publish", form: f.id, title: `Publish version ${f.latest} of “${f.title}”`, sub: `Version ${f.published} is live` });
    if (f.published != null && !f.responses) attention.push({ kind: "empty", form: f.id, title: `No answers yet on “${f.title}”`, sub: usesCodes(f.mode) ? "Issue enumerator codes and share the link" : "Share the link" });
    if (f.target && f.responses >= f.target) attention.push({ kind: "target", form: f.id, title: `“${f.title}” reached its target`, sub: `${f.responses} of ${f.target} answers. Close it, or raise the target.` });
  }

  // Enumerators with a code who haven't sent anything for a few days.
  const quiet = !seesForms ? [] : await all<{ name: string; form_id: string; title: string; created_at: string; last: string | null }>(c,
    `SELECT e.name, e.form_id, f.title, e.created_at,
            (SELECT MAX(received_at) FROM responses r WHERE r.enumerator_id = e.id AND r.is_test = 0) AS last
          FROM enumerators e JOIN forms f ON f.id = e.form_id LEFT JOIN enumerator_people p ON p.id = e.person_id
          WHERE e.active = 1 AND (p.id IS NULL OR p.active = 1) AND e.created_at < ?`,
    [iso(now - QUIET_DAYS * DAY)]);
  for (const e of quiet) {
    const since = e.last ? Date.parse(e.last) : Date.parse(e.created_at);
    if (now - since < QUIET_DAYS * DAY) continue;
    const n = Math.floor((now - since) / DAY);
    attention.push({ kind: "quiet", form: e.form_id, title: e.last ? `${e.name} hasn't sent anything for ${n} days` : `${e.name} hasn't sent any answers yet`, sub: e.title });
  }

  if (can(user, "team")) {
    const pending = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM team_users WHERE must_reset = 1 AND disabled = 0 AND email <> 'breakglass'"))?.n ?? 0);
    if (pending) attention.push({ kind: "team", title: `${pending} team member${pending === 1 ? " hasn't" : "s haven't"} set a password yet`, sub: "They need the temporary password you gave them" });
  }

  const order: Record<AttentionKind, number> = { translation: 0, quiet: 1, publish: 2, empty: 3, target: 4, team: 5 };
  attention.sort((a, b) => order[a.kind] - order[b.kind]);

  // Enquiries: how many are new, and open ones whose follow-up day (the team's own day) has passed.
  let enquiries: HomeEnquiries | undefined;
  if (can(user, "enquiries")) {
    const today = new Date(now - tz * 60_000).toISOString().slice(0, 10);
    const fresh = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM enquiries WHERE stage = 'new'"))?.n ?? 0);
    const overdue = (await all<{ id: string; name: string; organisation: string; follow_up_on: string }>(c,
      `SELECT id, name, organisation, follow_up_on FROM enquiries WHERE follow_up_on IS NOT NULL AND follow_up_on < ? AND stage IN ('new', 'contacted', 'in_conversation')
       ORDER BY follow_up_on LIMIT 6`, [today])).map((r) => ({ id: r.id, name: r.name, organisation: r.organisation, followUp: r.follow_up_on }));
    enquiries = { fresh, overdue };
  }
  return json({ recent: seesForms ? forms.slice(0, 8) : [], inProgress, attention, ...(enquiries ? { enquiries } : {}) } satisfies HomeReply, 200, { "cache-control": "private, no-store" });
}
