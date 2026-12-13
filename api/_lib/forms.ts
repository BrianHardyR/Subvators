// The form format: validation of form definitions and of incoming answers.
// See docs/SURVEYS_SPEC.md section 8.

import { MODES, QUESTION_TYPES, type Answers, type AnswerValue, type FormDefinition, type Mode, type Question } from "../../shared/form.js";

export { MODES };
export const TYPES: readonly string[] = QUESTION_TYPES;
export const ROLES = ["gender", "age", "place", "status"]; // built-in respondent details; forms can add their own
const ID = /^[a-z][a-z0-9_]{0,39}$/;
const FORM_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const optionIds = (options: unknown): string[] => (Array.isArray(options) ? options.map((o: { id?: unknown } | null) => String(o?.id ?? "")) : []);
// A rating ("score") question runs from min to max; older forms have neither and mean 0 to 10.
export const scoreMin = (q: Pick<Question, "min">): number => (q.min !== undefined && Number.isInteger(q.min) ? q.min : 0);
export const scoreMax = (q: Pick<Question, "max">): number => (q.max !== undefined && Number.isInteger(q.max) ? q.max : 10);

// The forms table keeps mode 'interviewer' or 'self'; a form for both is 'interviewer' with self_link = 1.
export const isMode = (m: unknown): m is Mode => typeof m === "string" && (MODES as readonly string[]).includes(m);
export const modeSql = (alias = ""): string => `CASE WHEN ${alias}self_link = 1 THEN 'both' ELSE ${alias}mode END`;
export const storedMode = (mode: Mode): { mode: "interviewer" | "self"; selfLink: 0 | 1 } => ({ mode: mode === "self" ? "self" : "interviewer", selfLink: mode === "both" ? 1 : 0 });
export const usesCodes = (mode: Mode | string): boolean => mode === "interviewer" || mode === "both";
export const usesLink = (mode: Mode | string): boolean => mode === "self" || mode === "both";

// The definition arrives from the editor or the AI as plain JSON, so every part is checked here; once
// there are no errors it is a FormDefinition.
type Loose<T> = { [K in keyof T]?: unknown };
export type Checked = { errors: string[]; warnings: string[] };

// Returns { errors, warnings }. A form with errors cannot be saved; warnings block publishing.
export function checkDefinition(input: unknown): Checked {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (m: string): void => { errors.push(m); };
  if (!input || typeof input !== "object") return { errors: ["The form is empty."], warnings };
  const def = input as Loose<FormDefinition>;
  if (!FORM_ID.test(String(def.id || ""))) err("The link name must be 3 to 64 lowercase letters, numbers or hyphens.");
  if (!isMode(def.mode)) err('Mode must be "interviewer", "self" or "both".');
  const langs: unknown[] | null = Array.isArray(def.languages) && def.languages.length ? def.languages : null;
  if (!langs) err("List at least one language; the first is the default.");
  else for (const l of langs) if (typeof l !== "string" || !LANG.test(l)) err(`"${l}" is not a language code (use codes like en, sw, ar).`);
  const main = String(langs?.[0] ?? "en");
  const text = (value: unknown, where: string): void => {
    const t = value as Record<string, unknown> | null;
    if (!t || typeof t !== "object" || !String(t[main] || "").trim()) { err(`${where} needs ${main} text.`); return; }
    for (const l of langs || []) if (l !== main && !String(t[String(l)] || "").trim()) warnings.push(`${where} has no ${String(l)} translation.`);
  };
  text(def.title, "The form title");
  if (!Array.isArray(def.questions) || !def.questions.length) { err("Add at least one question."); return { errors, warnings }; }

  const seen = new Map<string, Loose<Question>>();
  const questions = def.questions as unknown[];
  questions.forEach((value, i) => {
    const q = value as Loose<Question> | null;
    const where = `Question ${i + 1}${q && q.id ? ` (${String(q.id)})` : ""}`;
    if (!q || typeof q !== "object") return err(`${where} is empty.`);
    const qid = String(q.id || "");
    if (!ID.test(qid)) err(`${where}: the short name must start with a letter and use only lowercase letters, numbers and _.`);
    else if (seen.has(qid)) err(`${where}: the short name "${qid}" is used by another question too.`);
    if (!TYPES.includes(String(q.type))) err(`${where}: type must be one of ${TYPES.join(", ")}.`);
    text(q.text, where);
    // A respondent detail is one of the built-in ROLES, or a detail this form defines itself
    // (any short name, usually the question's own).
    if (q.role && !ID.test(String(q.role))) err(`${where}: the respondent detail needs a short name of lowercase letters, numbers and _.`);
    if (q.other && q.type !== "one" && q.type !== "many") err(`${where}: only one-answer and several-answer questions can have "Other".`);
    if (q.type === "one" || q.type === "many" || q.type === "scale") {
      if (!Array.isArray(q.options) || q.options.length < 2) err(`${where}: give at least two answer options.`);
      else {
        const ids = new Set();
        (q.options as unknown[]).forEach((value, j) => {
          const o = value as { id?: unknown; label?: unknown } | null;
          const oid = String(o?.id || "");
          if (!o || !ID.test(oid)) err(`${where}, option ${j + 1}: its short name must start with a letter and use lowercase letters, numbers and _.`);
          else if (ids.has(oid)) err(`${where}: two answer options share the short name "${oid}".`);
          else ids.add(oid);
          text(o?.label, `${where}, option ${j + 1}`);
        });
      }
    }
    if (q.type === "score") {
      // A rating runs from min to max in whole steps (0 to 10 unless set), at most 21 buttons.
      const lo = q.min ?? 0, hi = q.max ?? 10;
      if (typeof lo !== "number" || typeof hi !== "number" || !Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 100) err(`${where}: a rating's ends must be whole numbers from 0 to 100.`);
      else if (hi <= lo) err(`${where}: a rating's highest number must be above its lowest.`);
      else if (hi - lo > 20) err(`${where}: a rating can have at most 21 numbers to pick from.`);
      if (q.lowLabel != null) text(q.lowLabel, `${where}, label for the lowest number`);
      if (q.highLabel != null) text(q.highLabel, `${where}, label for the highest number`);
    }
    if (q.type === "number") {
      if (q.min != null && typeof q.min !== "number") err(`${where}: min must be a number.`);
      if (q.max != null && typeof q.max !== "number") err(`${where}: max must be a number.`);
    }
    if (q.showIf) {
      const entries = Object.entries(q.showIf as Record<string, unknown>);
      if (entries.length !== 1) err(`${where}: "only show if" must name exactly one earlier question.`);
      for (const [ref, want] of entries) {
        const target = seen.get(ref);
        if (!target) { err(`${where}: "only show if" refers to "${ref}", which is not an earlier question.`); continue; }
        const wanted = Array.isArray(want) ? want : [want];
        const valid = target.type === "consent" ? ["yes", "no"] : optionIds(target.options);
        for (const w of wanted) if (!valid.includes(String(w))) err(`${where}: "only show if" uses "${w}", which is not an answer to ${ref}.`);
      }
    }
    if (Array.isArray(q.endIf)) {
      const valid = q.type === "consent" ? ["yes", "no"] : optionIds(q.options);
      for (const w of q.endIf) if (!valid.includes(String(w))) err(`${where}: "end the form if" uses "${w}", which is not one of its answers.`);
    }
    if (qid) seen.set(qid, q);
  });
  if (def.needsCheck !== undefined && !Array.isArray(def.needsCheck)) err("needsCheck must be a list of language codes.");
  for (const l of Array.isArray(def.needsCheck) ? def.needsCheck : []) if ((langs || []).includes(l)) warnings.push(`The ${l} translation was drafted by AI and hasn't been checked by a team member yet.`);
  if (def.mode !== "self" && !questions.some((q) => (q as Loose<Question> | null)?.type === "consent")) warnings.push("Interviewer-led forms should start with a consent question.");
  return { errors, warnings };
}

// Is a question shown, given the answers so far?
export function isShown(q: Question, answers: Partial<Answers>): boolean {
  const [first] = Object.entries(q.showIf ?? {});
  if (!first) return true;
  const [ref, want] = first;
  const wanted = Array.isArray(want) ? want : [want];
  const a = answers[ref];
  return Array.isArray(a) ? a.some((v) => wanted.includes(v)) : typeof a === "string" && wanted.includes(a);
}

// Checks one response against its form version. Returns { clean } with only known, valid answers, or { error }.
export function cleanAnswers(def: FormDefinition, input: unknown): { clean: Answers; error?: undefined } | { error: string; clean?: undefined } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Answers are missing." };
  const answers = input as Record<string, unknown>;
  const clean: Answers = {};
  for (const q of def.questions) {
    if (!isShown(q, clean)) continue;
    const a = Object.hasOwn(answers, q.id) ? answers[q.id] : undefined;
    if (a === undefined || a === null || a === "") continue;
    const ids = optionIds(q.options);
    if (q.type === "one" || q.type === "scale") {
      if (q.other && a === "other") clean[q.id] = a;
      else if (typeof a !== "string" || !ids.includes(a)) return { error: `"${String(a)}" is not an answer to ${q.id}.` };
      else clean[q.id] = a;
    } else if (q.type === "many") {
      if (!Array.isArray(a)) return { error: `${q.id} expects a list of answers.` };
      const bad = a.find((v) => !ids.includes(v) && !(q.other && v === "other"));
      if (bad !== undefined) return { error: `"${String(bad)}" is not an answer to ${q.id}.` };
      clean[q.id] = [...new Set(a as string[])];
    } else if (q.type === "consent") {
      if (a !== "yes" && a !== "no") return { error: `${q.id} must be yes or no.` };
      clean[q.id] = a;
    } else if (q.type === "score") {
      const n = Number(a), lo = scoreMin(q), hi = scoreMax(q);
      if (!Number.isInteger(n) || n < lo || n > hi) return { error: `${q.id} must be a whole number from ${lo} to ${hi}.` };
      clean[q.id] = n;
    } else if (q.type === "number") {
      const n = Number(a);
      if (!Number.isFinite(n) || (q.min != null && n < q.min) || (q.max != null && n > q.max)) return { error: `${q.id} is out of range.` };
      clean[q.id] = n;
    } else if (q.type === "text") {
      clean[q.id] = String(a).slice(0, 4000);
    }
    const other = Object.hasOwn(answers, q.id + "_other") ? answers[q.id + "_other"] : undefined;
    const given: AnswerValue | undefined = clean[q.id];
    if (q.other && other && (given === "other" || (Array.isArray(given) && given.includes("other")))) clean[q.id + "_other"] = String(other).slice(0, 1000);
  }
  return { clean };
}

// Strips nothing secret today, but keeps the public shape explicit for the phone form.
export type PublicForm = Pick<FormDefinition, "id" | "mode" | "languages" | "title" | "questions"> & { version: number; languageNames: Record<string, string>; intro: FormDefinition["intro"] };
export function publicDefinition(def: FormDefinition, version: number): PublicForm {
  return { id: def.id, version, mode: def.mode, languages: def.languages, languageNames: def.languageNames || {}, title: def.title, intro: def.intro || null, questions: def.questions };
}

// A form is closed when the team closed it, or once its scheduled closing time (closes_at) has passed.
// Worked out on every request, so a schedule needs no background job. `at` is when it closed.
export type FormTimes = { status: string; closed_at?: string | null; closes_at?: string | null };
export function closedState(row: FormTimes | null | undefined, now = Date.now()): { closed: boolean; at: string | null } {
  if (!row) return { closed: false, at: null };
  if (row.status === "closed") return { closed: true, at: row.closed_at || row.closes_at || "" };
  if (row.status === "published" && row.closes_at && Date.parse(row.closes_at) <= now) return { closed: true, at: row.closes_at };
  return { closed: false, at: null };
}
