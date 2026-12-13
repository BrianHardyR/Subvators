// Fixed choices the form editor offers: answer types, respondent details, languages, rating ranges and scales.
import type { Question, QuestionType } from "@shared/form.js";

export const TYPE_LABELS: Record<QuestionType, string> = {
  one: "One answer", many: "Several answers", scale: "Scale (ordered, lowest first)", score: "Rating (pick a number)",
  number: "Number", text: "Written answer", consent: "Consent (yes or no)",
};
/** The order the type menu lists them in. */
export const TYPE_ORDER: QuestionType[] = ["one", "many", "scale", "score", "number", "text", "consent"];

/** The built-in respondent details ("" is none). */
export const ROLE_LABELS: Record<string, string> = { "": "None", gender: "Gender", age: "Age group", place: "Location", status: "Refugee or host status" };

/** Languages offered for AI translation, as [code, name]. */
export const LANGUAGES: [string, string][] = [
  ["sw", "Kiswahili"], ["ar", "Arabic"], ["pga", "Juba Arabic"], ["din", "Dinka"], ["nus", "Nuer"], ["bfa", "Bari"], ["keo", "Kakwa"],
  ["ach", "Acholi"], ["luo", "Dholuo"], ["tur", "Turkana"], ["so", "Somali"], ["am", "Amharic"], ["ti", "Tigrinya"], ["om", "Oromo"],
  ["rw", "Kinyarwanda"], ["rn", "Kirundi"], ["lg", "Luganda"], ["fr", "French"],
];

/** Common rating ranges. */
export const RANGES: [number, number][] = [[0, 10], [1, 5], [1, 7], [1, 10]];

/** Common ordered scales, answers lowest first. */
export const SCALES: [string, string[]][] = [
  ["Agreement", ["Strongly disagree", "Disagree", "Neither agree nor disagree", "Agree", "Strongly agree"]],
  ["Satisfaction", ["Very dissatisfied", "Dissatisfied", "Neither satisfied nor dissatisfied", "Satisfied", "Very satisfied"]],
  ["How often", ["Never", "Rarely", "Sometimes", "Often", "Always"]],
  ["Listening frequency", ["Never", "Less than once a week", "Once a week", "Several times a week", "Every day"]],
  ["Quality", ["Very poor", "Poor", "Fair", "Good", "Very good"]],
  ["Likelihood", ["Very unlikely", "Unlikely", "Not sure", "Likely", "Very likely"]],
  ["Importance", ["Not at all important", "Slightly important", "Moderately important", "Very important", "Extremely important"]],
  ["Ease", ["Very difficult", "Difficult", "Neither easy nor difficult", "Easy", "Very easy"]],
];

export const MODE_CHOICES = [
  { value: "interviewer", long: "Interviewer-led (enumerators with codes)", short: "Interviewer-led" },
  { value: "self", long: "Self-completed (anyone with the link)", short: "Self-completed" },
  { value: "both", long: "Both (anyone with the link, or enumerators with codes)", short: "Both: respondents and enumerators" },
] as const;

/** Questions whose answers are a list the editor edits. */
export const hasOptions = (q: Pick<Question, "type">): boolean => q.type === "one" || q.type === "many" || q.type === "scale";
