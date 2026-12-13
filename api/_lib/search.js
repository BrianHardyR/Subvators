// Meaning-based search over forms, questions and written answers (team only).
// 1. syncIndex keeps one row per searchable text in search_index, with its embedding (a 384-number
//    vector from an open-source model; see api/_lib/models.js). Only new or changed texts are embedded.
// 2. searchIndex finds candidates two ways - nearest vectors (meaning) and plain word matches - then
//    a cross-encoder reranker reads the query beside each candidate and orders them.
// Only consented answers are indexed. Locations, names and enumerator details are never indexed.
import { createHash } from "node:crypto";

export const DIM = 384;
const MAX_TEXT = 600;
const CANDIDATES = 50, KEYWORD = 20, RERANK = 40;
// When a result is kept. Measured on the real models with the sample form: on short texts (question
// titles, short answers) the reranker is noisy - "Gender of respondent" scored -2.2 for "new member",
// as high as genuine matches - while closeness in meaning separates them (genuine 0.39-0.46,
// unrelated 0.15-0.19). So a result is kept if every word typed appears in it, or it is close in
// meaning (>= 0.35), or the reranker is fairly sure (logit >= -1) and it is at least loosely close (>= 0.2).
const CLOSE = 0.35, RERANK_SURE = -1, LOOSE = 0.2;
// Ordering mixes both signals; meaning counts for more because it is steadier on short texts.
const SIM_WEIGHT = 10;
// "N/A", "none", "don't know"... say nothing, yet the reranker scores them as matches for almost any
// query (it gave "N/A" 1.1 for "new member"). They are never indexed.
const EMPTY_ANSWER = /^(n\s*\/?\s*a|na|none|nil|nill|null|nothing|nothing else|no|non|nope|not applicable|no comment|no comments|no answer|no idea|idk|i don'?t know|don'?t know|dont know|not sure|same|same as above|as above|ok|okay|yes|-+|\.+|\?+|x+)$/i;
export const isEmptyAnswer = (s) => { const t = String(s ?? "").trim().replace(/[.!\s]+$/, ""); return !t || EMPTY_ANSWER.test(t); };

const clip = (s, n = MAX_TEXT) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const tr = (t, lang) => (t && (t[lang] || Object.values(t)[0])) || "";

// Everything searchable, built from the database as it is now.
export async function collectDocs(c) {
  const versions = (await c.execute("SELECT v.form_id, v.version, v.definition FROM form_versions v JOIN forms f ON f.id = v.form_id")).rows;
  const defs = new Map(), latest = new Map();
  for (const r of versions) {
    let def; try { def = JSON.parse(r.definition); } catch { continue; }
    defs.set(r.form_id + "@" + r.version, def);
    if (!latest.has(r.form_id) || latest.get(r.form_id).v < Number(r.version)) latest.set(r.form_id, { v: Number(r.version), def });
  }
  const docs = [];
  for (const [form, { def }] of latest) {
    const main = def.languages?.[0] || "en";
    const title = clip(tr(def.title, main) || form, 200);
    docs.push({ id: "f:" + form, kind: "form", form, text: title, body: clip(title + ". " + tr(def.intro, main)), sub: "Form · /s/" + form, test: 0 });
    for (const q of def.questions || []) {
      const text = clip(tr(q.text, main), 300);
      if (!text) continue;
      const options = (q.options || []).map((o) => tr(o.label, main)).filter(Boolean).join(", ");
      docs.push({ id: "q:" + form + ":" + q.id, kind: "question", form, text, body: clip(text + (options ? " (" + options + ")" : "")), sub: "Question in " + title, test: 0 });
    }
  }
  const responses = (await c.execute("SELECT uid, form_id, version, is_test, answers FROM responses WHERE consent = 1")).rows;
  for (const r of responses) {
    const def = defs.get(r.form_id + "@" + r.version) || latest.get(r.form_id)?.def;
    if (!def) continue;
    const main = def.languages?.[0] || "en";
    const byId = new Map((def.questions || []).map((q) => [q.id, q]));
    let answers; try { answers = JSON.parse(r.answers); } catch { continue; }
    for (const [key, value] of Object.entries(answers || {})) {
      if (typeof value !== "string" || value.trim().length < 3 || isEmptyAnswer(value)) continue;
      // Only free text: written-answer questions and "Other, please specify".
      const other = key.endsWith("_other"), q = byId.get(other ? key.slice(0, -6) : key);
      if (!q || (!other && q.type !== "text")) continue;
      const text = clip(value);
      docs.push({ id: "a:" + r.uid + ":" + key, kind: "answer", form: r.form_id, text, body: text,
        sub: clip(tr(q.text, main), 120) + (other ? " (Other)" : "") + " · " + clip(tr(def.title, main) || r.form_id, 80), test: Number(r.is_test) ? 1 : 0 });
    }
  }
  return docs;
}

const hashOf = (d, tag) => createHash("sha256").update([tag, d.kind, d.form, d.text, d.body, d.sub, d.test].join("\u0000")).digest("base64url").slice(0, 22);

// Bring search_index up to date. Embeds at most `max` texts per call, so a large backlog is spread
// over several searches; `pending` says how many are still waiting.
export async function syncIndex(c, embed, tag, { max = 800 } = {}) {
  const docs = await collectDocs(c);
  const have = new Map((await c.execute("SELECT id, hash FROM search_index")).rows.map((r) => [r.id, r.hash]));
  const want = new Set();
  const todo = [];
  for (const d of docs) { want.add(d.id); d.hash = hashOf(d, tag); if (have.get(d.id) !== d.hash) todo.push(d); }
  const stale = [...have.keys()].filter((id) => !want.has(id));
  for (let i = 0; i < stale.length; i += 200) {
    const ids = stale.slice(i, i + 200);
    await c.execute({ sql: `DELETE FROM search_index WHERE id IN (${ids.map(() => "?").join(",")})`, args: ids });
  }
  const batch = todo.slice(0, max);
  // Identical texts (common in short answers) are embedded once.
  const unique = [...new Set(batch.map((d) => d.body))], vec = new Map();
  for (let i = 0; i < unique.length; i += 32) {
    const part = unique.slice(i, i + 32);
    (await embed(part)).forEach((v, j) => vec.set(part[j], JSON.stringify(Array.from(v))));
  }
  for (let i = 0; i < batch.length; i += 100) {
    await c.batch(batch.slice(i, i + 100).map((d) => ({
      sql: "INSERT OR REPLACE INTO search_index (id, kind, form_id, text, body, sub, test, hash, emb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, vector32(?))",
      args: [d.id, d.kind, d.form, d.text, d.body, d.sub, d.test, d.hash, vec.get(d.body)],
    })), "write");
  }
  return { indexed: batch.length, removed: stale.length, pending: todo.length - batch.length, total: docs.length };
}

const KINDS = { all: ["form", "question", "answer"], forms: ["form", "question"], answers: ["answer"] };

export async function searchIndex(c, query, scope, { embed, rerank, limit = 15 }) {
  const kinds = KINDS[scope] || KINDS.all;
  const q = clip(query, 200);
  if (q.length < 2) return [];
  const [qv] = await embed([q]);
  const inKinds = `kind IN (${kinds.map(() => "?").join(",")}) AND form_id IN (SELECT id FROM forms)`;
  const cols = "id, kind, form_id, text, body, sub, test";
  // Ask for extra nearest rows: identical answers are folded into one result below.
  const near = (await c.execute({
    sql: `SELECT ${cols}, vector_distance_cos(emb, vector32(?)) AS d FROM search_index WHERE ${inKinds} ORDER BY d LIMIT ${CANDIDATES * 4}`,
    args: [JSON.stringify(Array.from(qv)), ...kinds],
  })).rows;
  const like = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
  const words = (await c.execute({
    sql: `SELECT ${cols}, vector_distance_cos(emb, vector32(?)) AS d FROM search_index WHERE ${inKinds} AND (body LIKE ? ESCAPE '\\' OR sub LIKE ? ESCAPE '\\') LIMIT ${KEYWORD}`,
    args: [JSON.stringify(Array.from(qv)), ...kinds, like, like],
  })).rows;
  // One candidate per distinct text in the same form and place (sub); `more` counts the repeats.
  const byKey = new Map();
  const keyOf = (r) => [r.kind, r.form_id, r.sub, r.text.toLowerCase(), Number(r.test)].join("\u0000");
  for (const r of near) {
    const k = keyOf(r), hit = byKey.get(k);
    if (hit) hit.more++; else if (byKey.size < CANDIDATES) byKey.set(k, { ...r, sim: 1 - Number(r.d), exact: false, more: 0 });
  }
  // The SQL LIKE above finds candidates (it matches inside words: "age" in "language"). A result counts
  // as an exact match only if every word typed starts a word in its own text.
  const terms = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exactIn = (body) => terms.length > 0 && terms.every((t) => new RegExp("(^|[^\\p{L}\\p{N}])" + esc(t), "iu").test(body));
  for (const r of near) { const hit = byKey.get(keyOf(r)); if (hit && exactIn(r.body)) hit.exact = true; }
  for (const r of words) {
    const k = keyOf(r), hit = byKey.get(k);
    if (hit) hit.exact = hit.exact || exactIn(r.body);
    else byKey.set(k, { ...r, sim: 1 - Number(r.d), exact: exactIn(r.body), more: 0 });
  }
  const byId = byKey;
  // Exact word matches first, then the nearest in meaning, up to what the reranker reads.
  const cands = [...byId.values()].sort((a, b) => (b.exact - a.exact) || (b.sim - a.sim)).slice(0, RERANK);
  if (!cands.length) return [];
  const scores = await rerank(q, cands.map((r) => r.body));
  cands.forEach((r, i) => { r.score = scores[i]; });
  cands.forEach((r) => { r.rank = r.score + SIM_WEIGHT * r.sim + (r.exact ? 2 : 0); });
  return cands
    .filter((r) => !(r.kind === "answer" && isEmptyAnswer(r.text)))
    .filter((r) => r.exact || r.sim >= CLOSE || (r.score >= RERANK_SURE && r.sim >= LOOSE))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map((r) => ({ kind: r.kind, text: r.text, sub: r.sub, form: r.form_id, test: Boolean(Number(r.test)), more: r.more, score: Math.round(r.score * 100) / 100 }));
}

// A stand-in for the models in tests and local runs without them (SEARCH_FAKE=1): words and
// three-letter pieces hashed into 384 numbers. Finds shared words, not meaning.
function fakeVector(text) {
  const v = new Float32Array(DIM);
  const s = String(text).toLowerCase();
  const add = (piece, w) => { let h = 2166136261; for (const ch of piece) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); v[(h >>> 0) % DIM] += w; };
  for (const w of s.match(/\p{L}+/gu) || []) { add(w, 1); for (let i = 0; i + 3 <= w.length; i++) add(w.slice(i, i + 3), 0.3); }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
export const fakeModels = {
  tag: "fake",
  embed: async (texts) => texts.map(fakeVector),
  rerank: async (q, docs) => { const a = fakeVector(q); return docs.map((d) => { const b = fakeVector(d); let s = 0; for (let i = 0; i < DIM; i++) s += a[i] * b[i]; return s * 10 - 9; }); },
};
