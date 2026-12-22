// Meaning-based search over forms, questions, written answers and the analysis (team only): "What's
// related" findings, saved models and AI themes, built by api/_lib/search-analysis.ts.
// 1. syncIndex keeps one row per searchable text in search_index, with its embedding (a 384-number
//    vector from an open-source model; see api/_lib/models.ts). Only new or changed texts are embedded.
// 2. searchIndex finds candidates two ways - nearest vectors (meaning) and plain word matches - then
//    a cross-encoder reranker reads the query beside each candidate. The three orderings (meaning, words,
//    reranker) are combined by Reciprocal Rank Fusion, so a result high in any one of them rises.
// Questions and their answers carry the question's number as Insights shows it (Q4), so "Q4" finds them.
// Only consented answers are indexed. Locations, names and enumerator details are never indexed.
import { createHash } from "node:crypto";
import type { Client } from "@libsql/client";
import { all } from "./db.js";
import type { FormDefinition, Question, Text } from "../../shared/form.js";
import type { SearchKind, SearchLink, SearchResult, SearchScope } from "../../shared/api/search.js";
import { loadInsights } from "./insights-data.js";
import { analysisDocs } from "./search-analysis.js";

/** The two models search needs: text to vectors, and a score for how well each text answers a query. */
export type Models = {
  tag: string;
  embed: (texts: string[]) => Promise<ArrayLike<number>[]>;
  rerank: (query: string, docs: string[]) => Promise<number[]>;
  warm: () => void;
};
type Doc = { id: string; kind: SearchKind; form: string; text: string; body: string; sub: string; test: 0 | 1; hash?: string };
type IndexRow = { id: string; kind: SearchKind; form_id: string; text: string; body: string; sub: string; test: number; d: number };
type Candidate = IndexRow & { sim: number; exact: boolean; byNum: boolean; words: number; more: number; score: number; rank: number };

export const DIM = 384;
const MAX_TEXT = 600;
const CANDIDATES = 50, KEYWORD = 200, RERANK = 40;
// Reciprocal Rank Fusion (Cormack, Clarke and Buettcher, SIGIR 2009): each list a result is in adds
// 1 / (RRF_K + its place in that list). 60 is the constant from the paper and the usual default.
const RRF_K = 60;
/** A question number as Insights shows it: Q followed by digits. Typed alone, it is a lookup, not a meaning. */
const QNUM = /^q\d+$/i;
/** "question 7", "question no. 7", "qn 7", "Q 7", "Q.7" and "Q#7" are all written Q7 before words are matched. */
export const asNumbers = (q: string): string => q.replace(/(^|[^\p{L}\p{N}])(?:questions?|qn|q)\s*(?:no\.?|number|#)?\s*\.?\s*#?\s*(\d+)(?![\p{L}\p{N}])/giu, "$1q$2");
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
export const isEmptyAnswer = (s: unknown): boolean => { const t = String(s ?? "").trim().replace(/[.!\s]+$/, ""); return !t || EMPTY_ANSWER.test(t); };

const clip = (value: unknown, n = MAX_TEXT): string => { const s = String(value ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const tr = (t: Text | null | undefined, lang: string): string => (t && (t[lang] || Object.values(t)[0])) || "";

// Everything searchable, built from the database as it is now.
export async function collectDocs(c: Client): Promise<Doc[]> {
  const versions = await all<{ form_id: string; version: number; definition: string }>(c, "SELECT v.form_id, v.version, v.definition FROM form_versions v JOIN forms f ON f.id = v.form_id");
  const defs = new Map<string, FormDefinition>(), latest = new Map<string, { v: number; def: FormDefinition }>();
  for (const r of versions) {
    let def: FormDefinition; try { def = JSON.parse(r.definition) as FormDefinition; } catch { continue; }
    defs.set(r.form_id + "@" + r.version, def);
    const seen = latest.get(r.form_id);
    if (!seen || seen.v < Number(r.version)) latest.set(r.form_id, { v: Number(r.version), def });
  }
  const docs: Doc[] = [];
  // Question numbers follow the latest version, as in Insights: Q1 is the first question.
  const nums = new Map<string, string>();
  for (const [form, { def }] of latest) (def.questions || []).forEach((q, i) => nums.set(form + ":" + q.id, "Q" + (i + 1)));
  for (const [form, { def }] of latest) {
    const main = def.languages?.[0] || "en";
    const title = clip(tr(def.title, main) || form, 200);
    docs.push({ id: "f:" + form, kind: "form", form, text: title, body: clip(title + ". " + tr(def.intro, main)), sub: "Form · /s/" + form, test: 0 });
    for (const q of def.questions || []) {
      const text = clip(tr(q.text, main), 300);
      if (!text) continue;
      const options = (q.options || []).map((o) => tr(o.label, main)).filter(Boolean).join(", ");
      docs.push({ id: "q:" + form + ":" + q.id, kind: "question", form, text, body: clip(text + (options ? " (" + options + ")" : "")), sub: nums.get(form + ":" + q.id) + " · Question in " + title, test: 0 });
    }
  }
  const responses = await all<{ uid: string; form_id: string; version: number; is_test: number; answers: string }>(c, "SELECT uid, form_id, version, is_test, answers FROM responses WHERE consent = 1");
  for (const r of responses) {
    const def = defs.get(r.form_id + "@" + r.version) || latest.get(r.form_id)?.def;
    if (!def) continue;
    const main = def.languages?.[0] || "en";
    const byId = new Map<string, Question>((def.questions || []).map((q) => [q.id, q]));
    let answers: Record<string, unknown>; try { answers = JSON.parse(r.answers) as Record<string, unknown>; } catch { continue; }
    for (const [key, value] of Object.entries(answers || {})) {
      if (typeof value !== "string" || value.trim().length < 3 || isEmptyAnswer(value)) continue;
      // Only free text: written-answer questions and "Other, please specify".
      const other = key.endsWith("_other"), q = byId.get(other ? key.slice(0, -6) : key);
      if (!q || (!other && q.type !== "text")) continue;
      const text = clip(value), num = nums.get(r.form_id + ":" + q.id);
      docs.push({ id: "a:" + r.uid + ":" + key, kind: "answer", form: r.form_id, text, body: text,
        sub: (num ? num + " · " : "") + clip(tr(q.text, main), 120) + (other ? " (Other)" : "") + " · " + clip(tr(def.title, main) || r.form_id, 80), test: Number(r.is_test) ? 1 : 0 });
    }
  }
  // The analysis each form opens with in Insights: real answers, or test answers when it has only those.
  const counts = await all<{ form_id: string; real: number; test: number }>(c, "SELECT form_id, SUM(is_test = 0) AS real, SUM(is_test = 1) AS test FROM responses WHERE consent = 1 GROUP BY form_id");
  for (const n of counts) {
    if (!latest.has(n.form_id)) continue;
    try {
      const D = await loadInsights(c, n.form_id, Number(n.real) ? 0 : 1, null);
      if (typeof D !== "string") docs.push(...analysisDocs(D));
    } catch (err) { console.error("search: the analysis of " + n.form_id + " could not be indexed", err); }
  }
  return docs;
}

const hashOf = (d: Doc, tag: string): string => createHash("sha256").update([tag, d.kind, d.form, d.text, d.body, d.sub, d.test].join("\u0000")).digest("base64url").slice(0, 22);

// Bring search_index up to date. Embeds at most `max` texts per call, so a large backlog is spread
// over several searches; `pending` says how many are still waiting.
export type SyncResult = { indexed: number; removed: number; pending: number; total: number };
export async function syncIndex(c: Client, embed: Models["embed"], tag: string, { max = 800 } = {}): Promise<SyncResult> {
  const docs = await collectDocs(c);
  const have = new Map((await all<{ id: string; hash: string }>(c, "SELECT id, hash FROM search_index")).map((r) => [r.id, r.hash]));
  const want = new Set<string>();
  const todo: Doc[] = [];
  for (const d of docs) { want.add(d.id); d.hash = hashOf(d, tag); if (have.get(d.id) !== d.hash) todo.push(d); }
  const stale = [...have.keys()].filter((id) => !want.has(id));
  for (let i = 0; i < stale.length; i += 200) {
    const ids = stale.slice(i, i + 200);
    await c.execute({ sql: `DELETE FROM search_index WHERE id IN (${ids.map(() => "?").join(",")})`, args: ids });
  }
  const batch = todo.slice(0, max);
  // Identical texts (common in short answers) are embedded once.
  const unique = [...new Set(batch.map((d) => d.body))], vec = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 32) {
    const part = unique.slice(i, i + 32);
    (await embed(part)).forEach((v, j) => { const text = part[j]; if (text !== undefined) vec.set(text, JSON.stringify(Array.from(v))); });
  }
  for (let i = 0; i < batch.length; i += 100) {
    await c.batch(batch.slice(i, i + 100).map((d) => ({
      sql: "INSERT OR REPLACE INTO search_index (id, kind, form_id, text, body, sub, test, hash, emb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, vector32(?))",
      args: [d.id, d.kind, d.form, d.text, d.body, d.sub, d.test, d.hash ?? "", vec.get(d.body) ?? null],
    })), "write");
  }
  return { indexed: batch.length, removed: stale.length, pending: todo.length - batch.length, total: docs.length };
}

const KINDS: Record<SearchScope, SearchKind[]> = {
  all: ["form", "question", "answer", "finding", "model", "theme"], forms: ["form", "question"], answers: ["answer"], analysis: ["finding", "model", "theme"],
};

export async function searchIndex(c: Client, query: string, scope: SearchScope, { embed, rerank, limit = 15 }: Pick<Models, "embed" | "rerank"> & { limit?: number }): Promise<SearchResult[]> {
  const kinds = KINDS[scope] || KINDS.all;
  const q = clip(query, 200);
  if (q.length < 2) return [];
  const [qv] = await embed([q]);
  if (!qv) return [];
  const inKinds = `kind IN (${kinds.map(() => "?").join(",")}) AND form_id IN (SELECT id FROM forms)`;
  const cols = "id, kind, form_id, text, body, sub, test";
  // Ask for extra nearest rows: identical answers are folded into one result below.
  const near = await all<IndexRow>(c,
    `SELECT ${cols}, vector_distance_cos(emb, vector32(?)) AS d FROM search_index WHERE ${inKinds} ORDER BY d LIMIT ${CANDIDATES * 4}`,
    [JSON.stringify(Array.from(qv)), ...kinds]);
  // Word candidates: every row with any word typed in its text or its place (sub), questions first.
  const terms = [...new Set(asNumbers(q).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])];
  const likes = terms.map((t) => "%" + t.replace(/[\\%_]/g, (m) => "\\" + m) + "%");
  const words = likes.length ? await all<IndexRow>(c,
    `SELECT ${cols}, vector_distance_cos(emb, vector32(?)) AS d FROM search_index WHERE ${inKinds} AND (${likes.map(() => "body LIKE ? ESCAPE '\\' OR sub LIKE ? ESCAPE '\\'").join(" OR ")})
     ORDER BY CASE kind WHEN 'form' THEN 0 WHEN 'question' THEN 1 ELSE 2 END LIMIT ${KEYWORD}`,
    [JSON.stringify(Array.from(qv)), ...kinds, ...likes.flatMap((l) => [l, l])]) : [];
  // One candidate per distinct text in the same form and place (sub); `more` counts the repeats.
  const byKey = new Map<string, Candidate>();
  const keyOf = (r: IndexRow): string => [r.kind, r.form_id, r.sub, r.text.toLowerCase(), Number(r.test)].join("\u0000");
  const fresh = (r: IndexRow): Candidate => ({ ...r, sim: 1 - Number(r.d), exact: false, byNum: false, words: 0, more: 0, score: 0, rank: 0 });
  for (const r of near) {
    const k = keyOf(r), hit = byKey.get(k);
    if (hit) hit.more++; else if (byKey.size < CANDIDATES) byKey.set(k, fresh(r));
  }
  for (const r of words) if (!byKey.has(keyOf(r))) byKey.set(keyOf(r), fresh(r));
  // SQL LIKE finds candidates (it matches inside words: "age" in "language"). Here a word counts only
  // where it starts a word; a question number (Q4) counts only as a whole word in the place, so Q4 is not Q40.
  const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const starts = (hay: string, t: string): boolean => new RegExp("(^|[^\\p{L}\\p{N}])" + esc(t), "iu").test(hay);
  const whole = (hay: string, t: string): boolean => new RegExp("(^|[^\\p{L}\\p{N}])" + esc(t) + "($|[^\\p{L}\\p{N}])", "iu").test(hay);
  const ids = terms.filter((t) => QNUM.test(t)), plain = terms.filter((t) => !QNUM.test(t));
  // With a question number, the question comes first, then the analysis of it, then its answers.
  const KIND_ORDER: Record<SearchKind, number> = { form: 0, question: 1, theme: 2, finding: 2, model: 2, answer: 3 };
  // A question number typed is a lookup, not a ranking: only what has it is shown, the question before
  // its answers, and any other words typed (a form's name) put the best match first.
  for (const r of byKey.values()) r.byNum = ids.length > 0 && ids.every((t) => whole(r.sub, t));
  const numbered = [...byKey.values()].filter((r) => r.byNum);
  if (numbered.length) {
    for (const r of numbered) r.words = plain.filter((t) => starts(r.body, t) || starts(r.sub, t)).length;
    return results(c, numbered
      .filter((r) => !(r.kind === "answer" && isEmptyAnswer(r.text)))
      .sort((a, b) => b.words - a.words || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.sim - a.sim)
      .slice(0, limit), false);
  }
  // Words count by how rare they are (inverse document frequency, as in BM25): "the", "radio" or a form's
  // name, found in nearly every text, count for almost nothing, so they can't carry weak matches up.
  const N = Number((await all<{ n: number }>(c, `SELECT COUNT(*) AS n FROM search_index WHERE ${inKinds}`, kinds))[0]?.n ?? 0);
  const dfs = plain.length ? await all<Record<string, number>>(c,
    `SELECT ${plain.map((_, k) => `SUM(CASE WHEN body LIKE ? ESCAPE '\\' OR sub LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END) AS t${k}`).join(", ")} FROM search_index WHERE ${inKinds}`,
    [...plain.flatMap((t) => { const l = "%" + t.replace(/[\\%_]/g, (m) => "\\" + m) + "%"; return [l, l]; }), ...kinds]) : [];
  const idf = plain.map((_, k) => { const df = Number(dfs[0]?.["t" + k] ?? 0); return df ? Math.log(1 + (N - df + 0.5) / (df + 0.5)) : 0; });
  const total = idf.reduce((a, b) => a + b, 0);
  for (const r of byKey.values()) {
    r.exact = plain.length > 0 && plain.every((t) => starts(r.body, t));
    // A word in the text counts in full, in its place (the question or form it belongs to) half.
    r.words = plain.reduce((sum, t, k) => sum + (starts(r.body, t) ? idf[k]! : starts(r.sub, t) ? idf[k]! / 2 : 0), 0);
  }
  const cands = [...byKey.values()];
  if (!cands.length) return [];
  // The three orderings. Meaning and the reranker only list results they find at least loosely relevant;
  // words list results holding at least half of what the words typed weigh.
  const byMeaning = cands.filter((r) => r.sim >= LOOSE).sort((a, b) => b.sim - a.sim);
  const byWords = cands.filter((r) => total > 0 && r.words >= total / 2).sort((a, b) => b.words - a.words || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.body.length - b.body.length);
  const fuse = (lists: Candidate[][]): Map<Candidate, number> => {
    const f = new Map<Candidate, number>();
    for (const list of lists) list.forEach((r, i) => f.set(r, (f.get(r) ?? 0) + 1 / (RRF_K + i + 1)));
    return f;
  };
  // The reranker reads the best of the first two orderings, fused.
  const first = fuse([byMeaning, byWords]);
  const toRead = cands.filter((r) => first.has(r)).sort((a, b) => (first.get(b) ?? 0) - (first.get(a) ?? 0)).slice(0, RERANK);
  if (!toRead.length) return [];
  const scores = await rerank(q, toRead.map((r) => r.body));
  toRead.forEach((r, i) => { r.score = scores[i] ?? 0; });
  const byReranker = toRead.filter((r) => r.score >= RERANK_SURE).sort((a, b) => b.score - a.score);
  const fused = fuse([byMeaning, byWords, byReranker]);
  toRead.forEach((r) => { r.rank = fused.get(r) ?? 0; });
  return results(c, toRead
    .filter((r) => !(r.kind === "answer" && isEmptyAnswer(r.text)))
    .filter((r) => r.exact || r.sim >= CLOSE || (r.score >= RERANK_SURE && r.sim >= LOOSE))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit), true);
}

/**
 * The results as sent, each with where it opens. A question has no answers of its own, so it opens the
 * answers its form has: real ones, else test ones; with none yet there is no card to show, so it opens the
 * form instead (link null). Answers and the analysis open the answers they come from.
 */
async function results(c: Client, rows: Candidate[], scored: boolean): Promise<SearchResult[]> {
  const forms = [...new Set(rows.filter((r) => r.kind === "question").map((r) => r.form_id))];
  const views = new Map<string, boolean | null>();
  if (forms.length) {
    for (const f of await all<{ form_id: string; real: number; test: number }>(c,
      `SELECT form_id, SUM(is_test = 0) AS real, SUM(is_test = 1) AS test FROM responses WHERE consent = 1 AND form_id IN (${forms.map(() => "?").join(",")}) GROUP BY form_id`, forms)) {
      views.set(f.form_id, Number(f.real) ? false : Number(f.test) ? true : null);
    }
  }
  return rows.map((r) => {
    const own = Boolean(Number(r.test)), to = linkOf(r);
    const test = r.kind === "question" ? views.get(r.form_id) ?? null : own;
    return { kind: r.kind, text: r.text, sub: r.sub, form: r.form_id, link: to && test !== null ? { ...to, test } : null, test: own, more: r.more, score: scored ? Math.round(r.score * 100) / 100 : 0 };
  });
}

/**
 * Where a result opens in Insights, from its index id: q:<form>:<question> and a:<response>:<question>[_other]
 * open the question's card; t:<form>:<question>[_other]:<n> its themes; r:<form>:<a>:<b> the finding's card
 * (parts encoded, see analysisId); m:<form>:<name> runs the saved model.
 */
function linkOf(r: IndexRow): Omit<SearchLink, "test"> | null {
  const parts = r.id.split(":");
  const card = (key: string): string => (key.endsWith("_other") ? `#themes-${key}` : `#q-${key}`);
  switch (r.kind) {
    case "form": return null;
    case "question": case "answer": { const key = parts.at(-1) ?? ""; return { page: "questions", hash: `#q-${key.replace(/_other$/, "")}` }; }
    case "theme": return { page: "questions", hash: card(parts[2] ?? "") };
    case "finding": return { page: "analysis", hash: `#rel-${decodeURIComponent(parts[2] ?? "")}-${decodeURIComponent(parts[3] ?? "")}` };
    case "model": return { page: "analysis", hash: "#model-result", model: decodeURIComponent(parts.slice(2).join(":")) };
  }
}

// A stand-in for the models in tests and local runs without them (SEARCH_FAKE=1): words and
// three-letter pieces hashed into 384 numbers. Finds shared words, not meaning.
function fakeVector(text: string): Float32Array {
  const v = new Float32Array(DIM);
  const s = String(text).toLowerCase();
  const add = (piece: string, w: number): void => { let h = 2166136261; for (const ch of piece) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); v[(h >>> 0) % DIM]! += w; };
  for (const w of s.match(/\p{L}+/gu) || []) { add(w, 1); for (let i = 0; i + 3 <= w.length; i++) add(w.slice(i, i + 3), 0.3); }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
export const fakeModels: Models = {
  tag: "fake",
  warm() {},
  embed: async (texts) => texts.map(fakeVector),
  rerank: async (q, docs) => { const a = fakeVector(q); return docs.map((d) => { const b = fakeVector(d); let s = 0; for (let i = 0; i < DIM; i++) s += a[i]! * b[i]!; return s * 10 - 9; }); },
};
