// The phone form's rules for one interview: which questions show, when "Next" is allowed, and what is
// sent. Pure functions, so the tests can check them without a browser.
import type { AnswerValue, Question } from "./form.js";
import type { SentResponse } from "./api/public.js";

/** Answers while an interview is in progress (a number box can be emptied). */
export type Draft = Record<string, AnswerValue | undefined>;

/** Who is giving the answers: an enumerator interviewing someone, or the respondent on their own phone. */
export type By = "enumerator" | "respondent";

/** The interview in progress, kept on the phone between screens and restarts. */
export type Interview = {
  uid: string;
  version: number;
  lang: string;
  started: string;
  answers: Draft;
  /** Index into the questions shown so far. */
  at: number;
  by: By;
  link?: string | null;
  lat?: number;
  lng?: number;
};

/** One finished interview waiting on the phone (the old app's shape, so saved ones keep working). */
export type Outgoing = { uid: string; form: string; test: boolean; payload: SentResponse & { by: By }; savedAt: string };

/** Shown when it has no condition, or an earlier answer matches one of the wanted answers. */
export function isShown(q: Question, answers: Draft): boolean {
  if (!q.showIf) return true;
  const [ref] = Object.keys(q.showIf);
  if (ref === undefined) return true;
  const want = ([] as string[]).concat(q.showIf[ref] ?? []);
  const a = answers[ref];
  return Array.isArray(a) ? a.some((v) => want.includes(v)) : typeof a === "string" && want.includes(a);
}

export const visibleQuestions = (questions: Question[], answers: Draft): Question[] => questions.filter((q) => isShown(q, answers));

/** Has an answer (and "Other" has its words typed in). */
export function answered(q: Question, answers: Draft): boolean {
  const a = answers[q.id];
  if (a === undefined || a === "" || (Array.isArray(a) && !a.length)) return false;
  const hasOther = a === "other" || (Array.isArray(a) && a.includes("other"));
  return !(hasOther && !String(answers[`${q.id}_other`] ?? "").trim());
}

/** Numbers stay inside the question's range. */
export function inRange(q: Question, answers: Draft): boolean {
  const a = answers[q.id];
  if (q.type !== "number" || a === undefined) return true;
  return typeof a === "number" && Number.isFinite(a) && (q.min == null || a >= q.min) && (q.max == null || a <= q.max);
}

export function rangeText(q: Question): string {
  if (q.min != null && q.max != null) return `Enter a number from ${q.min} to ${q.max}.`;
  return q.min != null ? `Enter a number of at least ${q.min}.` : `Enter a number no bigger than ${q.max}.`;
}

/** This answer ends the form. */
export function ends(q: Question, answers: Draft): boolean {
  const a = answers[q.id];
  return Boolean(q.endIf) && typeof a === "string" && (q.endIf ?? []).includes(a);
}

/** The person agreed to take part: the form has no consent question, or its answer is "yes". */
export function consented(questions: Question[], answers: Draft): boolean {
  const q = questions.find((x) => x.type === "consent");
  return !q || answers[q.id] === "yes";
}

/** Only the answers to questions still shown are sent (an answer to a question later hidden is dropped). */
export function answersToSend(questions: Question[], answers: Draft): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  for (const q of visibleQuestions(questions, answers)) {
    const a = answers[q.id];
    if (a !== undefined) out[q.id] = a;
    const other = answers[`${q.id}_other`];
    if (other) out[`${q.id}_other`] = other;
  }
  return out;
}

/** A finished (or stopped) interview, ready to wait on the phone and be sent. */
export function outgoing(st: Interview, form: string, test: boolean, complete: boolean, answers: Record<string, AnswerValue>, now = new Date()): Outgoing {
  const finished = now.toISOString();
  const payload: Outgoing["payload"] = {
    uid: st.uid, version: st.version, lang: st.lang, started: st.started, finished, complete, answers,
    link: st.link ?? null, by: st.by,
    ...(st.lat !== undefined && st.lng !== undefined ? { lat: st.lat, lng: st.lng } : {}),
  };
  return { uid: st.uid, form, test, payload, savedAt: finished };
}
