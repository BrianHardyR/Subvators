// Changes to a form definition that keep it consistent: short names, answer renames, languages, tidying before save.
import { toRaw } from "vue";
import type { FormDefinition, Option, Question, Text } from "@shared/form.js";
import type { AiNote } from "@shared/api/ai.js";
import { LANGUAGES, ROLE_LABELS, hasOptions } from "./constants.js";

/** An AI comment in the margin: about one question (its id) or the whole form (null). */
export type Note = { key: string; question: string | null; text: string; resolved: boolean };

/** A short name from words: lowercase letters, numbers and underscores, at most 40. */
export function slug(s: string, fallback: string): string {
  let out = String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  if (/^\d/.test(out)) out = `o_${out}`.slice(0, 40);
  return out || fallback;
}

/** base, or base_2, base_3… whichever isn't taken. */
export function unique(base: string, taken: string[]): string {
  let id = base, n = 2;
  while (taken.includes(id)) id = `${base}_${n++}`.slice(0, 40);
  return id;
}

/** Whether a translated text has words in any language. */
export const hasText = (t: Text | null | undefined): boolean => Boolean(t && Object.values(t).some((v) => String(v).trim()));

export function langName(def: FormDefinition, code: string): string {
  const named = def.languageNames?.[code];
  if (named) return named;
  if (code === "en") return "English";
  return LANGUAGES.find((l) => l[0] === code)?.[1] ?? code;
}

/** A question's answers as the rules about it use them (consent is yes or no). */
export function answersOf(def: FormDefinition, q: Question): { id: string; label: string }[] {
  if (q.type === "consent") return [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }];
  const main = def.languages[0] ?? "en";
  return (q.options ?? []).map((o) => ({ id: o.id, label: o.label[main] || o.id }));
}

/** An answer's id changed (or it went, to = null): other questions' "only show if" and this one's end rule follow. */
export function renameAnswer(def: FormDefinition, q: Question, from: string, to: string | null): void {
  for (const x of def.questions) {
    const cond = x.showIf?.[q.id];
    if (x.showIf && cond !== undefined) {
      const list = ([] as string[]).concat(cond).map((a) => (a === from ? to : a)).filter((a): a is string => Boolean(a));
      if (list.length) x.showIf[q.id] = list; else delete x.showIf;
    }
  }
  if (q.endIf) {
    q.endIf = q.endIf.map((a) => (a === from ? to : a)).filter((a): a is string => Boolean(a));
    if (!q.endIf.length) delete q.endIf;
  }
}

/** Give an answer still called o1, o2… a short name from its words. */
export function nameAnswer(def: FormDefinition, q: Question, o: Option): void {
  const words = o.label[def.languages[0] ?? "en"];
  if (!/^o\d+$/.test(o.id) || !words) return;
  const old = o.id;
  o.id = unique(slug(words, old), (q.options ?? []).filter((x) => x !== o).map((x) => x.id));
  if (o.id !== old) renameAnswer(def, q, old, o.id);
}

/** A new answer with an unused o<n> id. */
export function blankAnswer(q: Question): Option {
  const taken = (q.options ?? []).map((x) => x.id);
  let n = taken.length + 1;
  while (taken.includes(`o${n}`)) n++;
  return { id: `o${n}`, label: {} };
}

/** Answers from words, each with a short name. */
export function answersFrom(lines: string[], main: string, taken: string[] = []): Option[] {
  const ids = [...taken];
  return lines.map((l) => {
    const id = unique(slug(l, `o${ids.length + 1}`), ids);
    ids.push(id);
    return { id, label: { [main]: l } };
  });
}

/** Lines of a pasted list, without numbering or bullets. */
export const pastedLines = (text: string): string[] =>
  text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|[a-z][.)])\s+/i, "").trim()).filter(Boolean);

export function removeLanguage(def: FormDefinition, l: string): void {
  const strip = (t: Text | null | undefined): void => { if (t) delete t[l]; };
  def.languages = def.languages.filter((x) => x !== l);
  if (def.needsCheck) { def.needsCheck = def.needsCheck.filter((x) => x !== l); if (!def.needsCheck.length) delete def.needsCheck; }
  if (def.languageNames) delete def.languageNames[l];
  strip(def.title); strip(def.intro);
  for (const q of def.questions) {
    strip(q.text); strip(q.note); strip(q.lowLabel); strip(q.highLabel);
    for (const o of q.options ?? []) strip(o.label);
  }
}

/** The answer type changed: drop what no longer applies, add what's needed. */
export function changeType(q: Question): void {
  if (hasOptions(q)) {
    const have = q.options ?? [];
    if (have.length < 2) q.options = [...have, { id: "o1", label: {} }, { id: "o2", label: {} }].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i).slice(0, 2);
  } else delete q.options;
  if (q.type !== "one" && q.type !== "many") delete q.other;
  if (q.type !== "number" && q.type !== "score") { delete q.min; delete q.max; }
  if (q.type === "score") {
    const { min, max } = q;
    const ok = Number.isInteger(min) && Number.isInteger(max) && min !== undefined && max !== undefined && max - min <= 20 && min >= 0 && max <= 100 && max > min;
    if (!ok) { delete q.min; delete q.max; }
  } else { delete q.lowLabel; delete q.highLabel; }
  if (!hasOptions(q) && q.type !== "consent") delete q.endIf;
  if (q.type === "consent") q.endIf = ["no"];
}

/** Why question i can't move by one place (up -1, down +1), or null when it can. */
export function cantMove(def: FormDefinition, i: number, by: -1 | 1): string | null {
  const qs = def.questions, q = qs[i], other = qs[i + by];
  if (!q || !other) return "It's already at the end.";
  const dep = q.showIf && Object.keys(q.showIf)[0];
  if (by < 0 && other.id === dep) return `Q${i + 1} depends on the question above it, so it can't move above it.`;
  if (by > 0 && other.showIf && Object.keys(other.showIf)[0] === q.id) return "The question below depends on this one, so it can't move below it.";
  return null;
}

/** A copy of question i for right below it: a new short name, "only show if" kept, the end rule and detail not. */
export function copyOf(def: FormDefinition, i: number): Question | null {
  const q = def.questions[i];
  if (!q) return null;
  const copy = structuredClone(toRaw(q)) as Question;
  copy.id = unique(`${q.id}_copy`.slice(0, 34), def.questions.map((x) => x.id));
  delete copy.role; // two questions can't both be the same respondent detail
  delete copy.endIf;
  return copy;
}

/** A new short name for a question: rules, details and comments that point at it follow. */
export function renameQuestion(def: FormDefinition, q: Question, wanted: string, notes: Note[]): void {
  const next = unique(slug(wanted, q.id), def.questions.filter((x) => x !== q).map((x) => x.id));
  if (next === q.id) return;
  for (const x of def.questions) {
    const cond = x.showIf?.[q.id];
    if (cond !== undefined) x.showIf = { [next]: cond };
    if (x.role === q.id) x.role = next;
  }
  for (const n of notes) if (n.question === q.id) n.question = next;
  q.id = next;
}

/** The respondent-detail menu: the built-in details, details this form defines, and "make this one a detail". */
export function roleChoices(def: FormDefinition, q: Question): [string, string][] {
  const main = def.languages[0] ?? "en";
  const out: [string, string][] = Object.entries(ROLE_LABELS);
  const seen = new Set<string>();
  for (const x of def.questions) {
    if (!x.role || ROLE_LABELS[x.role] !== undefined || seen.has(x.role)) continue;
    seen.add(x.role);
    const owner = def.questions.find((y) => y.id === x.role) ?? x;
    const text = owner.text[main] || x.role;
    out.push([x.role, `${text.length > 40 ? `${text.slice(0, 38)}…` : text} (Q${def.questions.indexOf(owner) + 1})`]);
  }
  if (!seen.has(q.id) && ROLE_LABELS[q.id] === undefined) out.push(["__self", "＋ Make this question a respondent detail"]);
  return out;
}

/** Empty answer boxes go when at least two answers remain. Returns how many went. */
export function dropEmptyAnswers(def: FormDefinition): number {
  let dropped = 0;
  for (const q of def.questions) {
    if (!hasOptions(q) || !q.options) continue;
    const filled = q.options.filter((o) => hasText(o.label));
    if (filled.length >= 2 && filled.length < q.options.length) {
      for (const o of q.options) if (!filled.includes(o)) renameAnswer(def, q, o.id, null);
      dropped += q.options.length - filled.length;
      q.options = filled;
    }
  }
  return dropped;
}

/** Optional texts left empty are removed, so the saved form has none. */
export function tidy(def: FormDefinition): void {
  if (def.intro && !hasText(def.intro)) delete def.intro;
  for (const q of def.questions) {
    if (q.note && !hasText(q.note)) delete q.note;
    if (q.lowLabel && !hasText(q.lowLabel)) delete q.lowLabel;
    if (q.highLabel && !hasText(q.highLabel)) delete q.highLabel;
  }
}

let noteSeq = 0;
/** AI comments as the margin shows them. Older copies kept them as "q1: text". */
export function normNotes(list: readonly (AiNote | Note | string)[] | undefined): Note[] {
  return (list ?? []).map((n): Note => {
    if (typeof n === "string") {
      const m = /^([a-z0-9_]+):\s*(.*)$/i.exec(n);
      n = m ? { question: m[1] ?? null, text: m[2] ?? "" } : { question: null, text: n };
    }
    return { key: `n${++noteSeq}`, question: n.question || null, text: String(n.text || ""), resolved: "resolved" in n ? n.resolved : false };
  }).filter((n) => n.text);
}

/** A new blank form; interviews start with a consent question. */
export function blankForm(id: string, mode: FormDefinition["mode"]): FormDefinition {
  const def: FormDefinition = { id, mode, languages: ["en"], title: { en: "" }, questions: [] };
  if (mode !== "self") def.questions.push({ id: "consent", type: "consent", text: { en: "Do you agree to take part in this interview?" }, required: true, endIf: ["no"] });
  return def;
}

/** A blank question: one answer, two empty answers. */
export function blankQuestion(def: FormDefinition): Question {
  const taken = def.questions.map((x) => x.id);
  let n = def.questions.length + 1;
  while (taken.includes(`q${n}`)) n++;
  return { id: `q${n}`, type: "one", text: {}, required: true, options: [{ id: "o1", label: {} }, { id: "o2", label: {} }] };
}

/** A stable key for a question or answer object, so a rename doesn't rebuild its card. */
const ids = new WeakMap<object, number>();
let idSeq = 0;
export function keyOf(o: object): number {
  const raw = toRaw(o);
  let k = ids.get(raw);
  if (k === undefined) { k = ++idSeq; ids.set(raw, k); }
  return k;
}
