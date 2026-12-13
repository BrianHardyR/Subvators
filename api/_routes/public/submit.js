// POST /api/public/submit {form, responses: [...], test} - phones send saved interviews.
// Interviewer-led forms need the enumerator token. Each response's uid makes resending safe.
// Returns which uids were accepted (including ones already received) and which were refused, with reasons.
import { db } from "../../_lib/db.js";
import { readSession, readToken } from "../../_lib/auth.js";
import { cleanAnswers, closedState } from "../../_lib/forms.js";
import { json, error, readJson, clientKey, logEvent, pruneRateRows } from "../../_lib/http.js";

const MAX_BATCH = 200;
// Per connection, as a guard against flooding. Mobile networks put many phones behind one address, so this is generous.
const SELF_PER_HOUR = 300;
const UID = /^[A-Za-z0-9_-]{8,64}$/;
const iso = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

export async function POST(request) {
  let body;
  try { body = await readJson(request, 2_000_000); } catch (err) { return error(err.status || 400, err.message); }
  const formId = String(body.form || "");
  const list = Array.isArray(body.responses) ? body.responses : [];
  if (!list.length) return error(400, "Nothing to send.");
  if (list.length > MAX_BATCH) return error(413, `Send at most ${MAX_BATCH} interviews at a time.`);

  const c = await db();
  await pruneRateRows(c);
  const form = (await c.execute({ sql: "SELECT mode, status, closed_at, closes_at FROM forms WHERE id = ?", args: [formId] })).rows[0];
  if (!form) return error(404, "This form isn't available.");

  // Test answers come from signed-in team members previewing a form; they are kept apart from real data.
  const isTest = body.test === true;
  if (isTest) {
    const user = await readSession(request, c);
    if (!user || user.mustReset) return error(401, "Sign in to Studio to send test answers.");
  } else if (form.status !== "published" && form.status !== "closed") return error(403, "This form isn't accepting answers.");
  // A closed form still accepts interviews started before it closed (phones may send them days later,
  // and an interview under way at the closing time can be finished).
  const shut = closedState(form);
  const closedAt = shut.closed && !isTest ? shut.at : null;

  let enumeratorId = null;
  if (form.mode === "interviewer" && !isTest) {
    const t = readToken(request);
    if (!t || t.kind !== "enumerator" || t.f !== formId) return error(401, "Sign this phone in with your enumerator code again.");
    const e = (await c.execute({ sql: "SELECT active FROM enumerators WHERE id = ? AND form_id = ?", args: [t.e, formId] })).rows[0];
    if (!e || !Number(e.active)) return error(403, "This enumerator code has been withdrawn. Check with your supervisor.");
    enumeratorId = t.e;
  }
  if (form.mode === "self" && !isTest) {
    const key = "self|" + formId + "|" + clientKey(request);
    const since = new Date(Date.now() - 3600e3).toISOString();
    const n = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", args: [key, since] })).rows[0].n);
    if (n + list.length > SELF_PER_HOUR) return error(429, "Too many answers from this connection. Try again later.");
    await c.batch(list.map(() => ({ sql: "INSERT INTO rate_events (key) VALUES (?)", args: [key] })), "write");
  }

  const versions = new Map();
  const accepted = [];
  const rejected = [];
  const stmts = [];
  for (const r of list) {
    const uid = String((r && r.uid) || "");
    if (!UID.test(uid)) { rejected.push({ uid, reason: "Missing or invalid id." }); continue; }
    if (closedAt !== null) { const began = iso(r.started) || iso(r.finished); if (!began || began > closedAt) { rejected.push({ uid, reason: "The form had closed before this was started." }); continue; } }
    const version = Number(r.version);
    if (!versions.has(version)) {
      const row = (await c.execute({ sql: "SELECT definition, status FROM form_versions WHERE form_id = ? AND version = ?", args: [formId, version] })).rows[0];
      versions.set(version, row && (isTest || row.status === "published") ? JSON.parse(row.definition) : null);
    }
    const def = versions.get(version);
    if (!def) { rejected.push({ uid, reason: "Unknown form version." }); continue; }
    const { clean, error: problem } = cleanAnswers(def, r.answers);
    if (problem) { rejected.push({ uid, reason: problem }); continue; }
    const consentQ = def.questions.find((q) => q.type === "consent");
    const consent = consentQ ? clean[consentQ.id] === "yes" : true;
    const lat = form.mode === "interviewer" && Number.isFinite(r.lat) ? Math.round(r.lat * 1000) / 1000 : null;
    const lng = form.mode === "interviewer" && Number.isFinite(r.lng) ? Math.round(r.lng * 1000) / 1000 : null;
    const lang = def.languages.includes(r.lang) ? r.lang : def.languages[0];
    stmts.push({
      sql: `INSERT INTO responses (uid, form_id, version, lang, enumerator_id, started_at, finished_at, complete, consent, lat, lng, answers, is_test)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO NOTHING`,
      args: [uid, formId, version, lang, enumeratorId, iso(r.started), iso(r.finished), r.complete === true && consent ? 1 : 0, consent ? 1 : 0, lat, lng, JSON.stringify(consent ? clean : {}), isTest ? 1 : 0],
    });
    accepted.push(uid);
  }
  if (stmts.length) await c.batch(stmts, "write");
  if (rejected.length) await logEvent(c, "warn", "responses refused", { form: formId, rejected: rejected.slice(0, 20) });
  return json({ accepted, rejected });
}
