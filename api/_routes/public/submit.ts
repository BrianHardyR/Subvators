// POST /api/public/submit {form, responses: [...], test} - phones send saved interviews.
// Test answers need a signed-in member with the "forms" scope. Interviewer-led forms need the enumerator
// token; forms for both take answers with a token (enumerators) or without (respondents). Each response's uid makes resending safe. Every answer records who filled it in,
// the tracked link it came through (respondents), and roughly where it was sent from: the phone's own
// location when it was allowed (rounded to about 100 m), else the town Vercel's network reports.
// A refusal (consent "no") records only that consent was declined: no answers, location or times.
// Returns which uids were accepted (including ones already received) and which were refused, with reasons.
import type { InStatement } from "@libsql/client";
import { all, db, one } from "../../_lib/db.js";
import { readSession, readToken } from "../../_lib/auth.js";
import { can } from "../../../shared/scopes.js";
import { cleanAnswers, closedState, modeSql } from "../../_lib/forms.js";
import { networkPlace, LINK_CODE } from "../../_lib/place.js";
import { tokenAssignment } from "../../_lib/enumerators.js";
import { json, error, readJson, clientKey, logEvent, pruneRateRows } from "../../_lib/http.js";
import type { FormDefinition } from "../../../shared/form.js";
import type { SentResponse, Submitted } from "../../../shared/api/public.js";

/** A response as received: every field still to be checked. */
type Received = Partial<Record<keyof SentResponse, unknown>>;

const MAX_BATCH = 200;
// Per connection, as a guard against flooding. Mobile networks put many phones behind one address, so this is generous.
const SELF_PER_HOUR = 300;
const RESPONDENT_GRACE_MS = 24 * 3600e3;
const UID = /^[A-Za-z0-9_-]{8,64}$/;
const iso = (v: unknown): string | null => (typeof v === "string" && v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 2_000_000);
  const formId = String(body.form || "");
  const list: Received[] = (Array.isArray(body.responses) ? (body.responses as unknown[]) : []).map((r) => (r && typeof r === "object" ? (r as Received) : {}));
  if (!list.length) return error(400, "Nothing to send.");
  if (list.length > MAX_BATCH) return error(413, `Send at most ${MAX_BATCH} interviews at a time.`);

  const c = await db();
  await pruneRateRows(c);
  const form = await one<{ mode: string; status: string; closed_at: string | null; closes_at: string | null }>(c, `SELECT ${modeSql()} AS mode, status, closed_at, closes_at FROM forms WHERE id = ?`, [formId]);
  if (!form) return error(404, "This form isn't available.");

  // Test answers come from signed-in team members previewing a form; they are kept apart from real data.
  const isTest = body.test === true;
  if (isTest) {
    const user = await readSession(request, c);
    if (!user || user.mustReset) return error(401, "Sign in to Studio to send test answers.");
    if (!can(user, "forms")) return error(403, "Only people who work on forms can send test answers.");
  } else if (form.status !== "published" && form.status !== "closed") return error(403, "This form isn't accepting answers.");
  // A closed form still accepts interviews started before it closed (phones may send them days later,
  // and an interview under way at the closing time can be finished).
  const shut = closedState(form);
  const closedAt = shut.closed && !isTest ? shut.at : null;

  let enumeratorId: string | null = null;
  // On a form for both, a phone signed in with a code sends its interviews with the token; respondents don't.
  const byEnumerator = !isTest && (form.mode === "interviewer" || (form.mode === "both" && Boolean(request.headers.get("authorization"))));
  if (byEnumerator) {
    const check = await tokenAssignment(c, readToken(request), formId);
    if (!check.ok) return error(check.status, check.message);
    enumeratorId = check.e.id;
  }
  // Respondents' own times can't be trusted, so after a day past the closing time their answers are refused
  // whatever start time they claim. Enumerators' interviews (signed phones) may arrive later.
  if (!byEnumerator && closedAt !== null && Date.now() - Date.parse(closedAt) > RESPONDENT_GRACE_MS) return error(410, "This survey has closed.");
  if (!byEnumerator && !isTest) {
    const key = "self|" + formId + "|" + clientKey(request);
    const since = new Date(Date.now() - 3600e3).toISOString();
    const n = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", [key, since]))?.n ?? 0);
    if (n + list.length > SELF_PER_HOUR) return error(429, "Too many answers from this connection. Try again later.");
    await c.batch(list.map(() => ({ sql: "INSERT INTO rate_events (key) VALUES (?)", args: [key] })), "write");
  }

  const place = networkPlace(request);
  // Tracked links this batch names, checked against the form; a stopped link counts as the main link.
  const named = [...new Set(list.map((r) => String(r.link || "")).filter((l) => LINK_CODE.test(l)))].slice(0, 20);
  const liveLinks = new Set(named.length ? (await all<{ id: string }>(c, `SELECT id FROM share_links WHERE form_id = ? AND active = 1 AND id IN (${named.map(() => "?").join(",")})`, [formId, ...named])).map((r) => r.id) : []);

  const versions = new Map<number, FormDefinition | null>();
  const accepted: string[] = [];
  const rejected: Submitted["rejected"] = [];
  const stmts: InStatement[] = [];
  for (const r of list) {
    const uid = String(r.uid || "");
    if (!UID.test(uid)) { rejected.push({ uid, reason: "Missing or invalid id." }); continue; }
    if (closedAt !== null) { const began = iso(r.started) || iso(r.finished); if (!began || began > closedAt) { rejected.push({ uid, reason: "The form had closed before this was started." }); continue; } }
    const version = Number(r.version);
    if (!versions.has(version)) {
      const row = await one<{ definition: string; status: string }>(c, "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", [formId, version]);
      versions.set(version, row && (isTest || row.status === "published") ? (JSON.parse(row.definition) as FormDefinition) : null);
    }
    const def = versions.get(version);
    if (!def) { rejected.push({ uid, reason: "Unknown form version." }); continue; }
    const checked = cleanAnswers(def, r.answers);
    if (checked.error !== undefined) { rejected.push({ uid, reason: checked.error }); continue; }
    const clean = checked.clean;
    const consentQ = def.questions.find((q) => q.type === "consent");
    const consent = consentQ ? clean[consentQ.id] === "yes" : true;
    const link = !byEnumerator && liveLinks.has(String(r.link || "")) ? String(r.link) : null;
    const lang = typeof r.lang === "string" && def.languages.includes(r.lang) ? r.lang : def.languages[0] ?? null;
    const by = byEnumerator ? "enumerator" : "respondent";
    if (!consent) {
      // A refusal records only that consent was declined, with what counting refusals needs: the form and
      // version, when it arrived (received_at), the test flag, who asked (the enumerator, or the tracked
      // link a respondent came through) and the language. No answers, no location of any kind and no
      // interview times: someone who said no has agreed to nothing being kept about them.
      stmts.push({
        sql: `INSERT INTO responses (uid, form_id, version, lang, enumerator_id, complete, consent, answers, is_test, link_id, filled_by)
              VALUES (?, ?, ?, ?, ?, 0, 0, '{}', ?, ?, ?) ON CONFLICT(uid) DO NOTHING`,
        args: [uid, formId, version, lang, enumeratorId, isTest ? 1 : 0, link, by],
      });
      accepted.push(uid);
      continue;
    }
    const rlat = typeof r.lat === "number" ? r.lat : NaN, rlng = typeof r.lng === "number" ? r.lng : NaN;
    const onEarth = Number.isFinite(rlat) && Number.isFinite(rlng) && Math.abs(rlat) <= 90 && Math.abs(rlng) <= 180;
    const lat = onEarth ? Math.round(rlat * 1000) / 1000 : null;
    const lng = onEarth ? Math.round(rlng * 1000) / 1000 : null;
    const geo = onEarth ? "device" : place.country || place.city ? "network" : null;
    stmts.push({
      sql: `INSERT INTO responses (uid, form_id, version, lang, enumerator_id, started_at, finished_at, complete, consent, lat, lng, answers, is_test,
              link_id, filled_by, geo_source, country, region, city)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO NOTHING`,
      args: [uid, formId, version, lang, enumeratorId, iso(r.started), iso(r.finished), r.complete === true ? 1 : 0, lat, lng, JSON.stringify(clean), isTest ? 1 : 0,
        link, by, geo, place.country, place.region, place.city],
    });
    accepted.push(uid);
  }
  if (stmts.length) await c.batch(stmts, "write");
  if (rejected.length) await logEvent(c, "warn", "responses refused", { form: formId, rejected: rejected.slice(0, 20) });
  return json({ accepted, rejected } satisfies Submitted);
}
