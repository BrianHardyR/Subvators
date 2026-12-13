// The form format, shared by the API and the Vue apps. See docs/SURVEYS_SPEC.md section 8.

export const QUESTION_TYPES = ["one", "many", "text", "number", "scale", "score", "consent"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Who fills a form in: enumerators with codes, respondents with the link, or both. */
export const MODES = ["interviewer", "self", "both"] as const;
export type Mode = (typeof MODES)[number];

/** Text in each of the form's languages, keyed by language code ("en", "sw"). */
export type Text = Record<string, string>;

export type Option = { id: string; label: Text };

export type Question = {
  id: string;
  type: QuestionType;
  text: Text;
  required?: boolean;
  /** A note shown under the question. */
  note?: Text;
  options?: Option[];
  /** One-answer and several-answer questions: offer "Other" with a box to type in. */
  other?: boolean;
  /** Ratings: the ends (0 to 10 when unset). Numbers: the allowed range. */
  min?: number;
  max?: number;
  lowLabel?: Text;
  highLabel?: Text;
  /** A respondent detail: one of ROLES, or a short name this form defines. */
  role?: string;
  /** Show only when an earlier question has one of these answers: { questionId: answer(s) }. */
  showIf?: Record<string, string | string[]>;
  /** End the form when one of these answers is given. */
  endIf?: string[];
};

export type Targets = { by: string; groups: Record<string, number> };

export type FormDefinition = {
  id: string;
  mode: Mode;
  /** The first language is the default. */
  languages: string[];
  languageNames?: Record<string, string>;
  /** Languages drafted by AI and not yet checked by a team member. */
  needsCheck?: string[];
  title: Text;
  intro?: Text | null;
  targets?: Targets;
  questions: Question[];
};

/** One answer as sent: an option id, a list of them, a number or text. */
export type AnswerValue = string | number | string[];
export type Answers = Record<string, AnswerValue>;
