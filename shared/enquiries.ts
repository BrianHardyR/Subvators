// Enquiries: messages sent with the website's contact form (shared/web-settings.ts ContactFormSettings),
// worked on in Studio under Team › Enquiries. The rules for what a message may contain are here, used by
// the server (POST /api/public/contact) and by the website's script, so both say the same thing.
//
// These are partner contacts (people who want to work with Subvators), kept apart from survey answers:
// they are never searched, never shown in Insights, and "Not a fit" ones are deleted after the period set
// in the contact form's settings.
import { isEmail, type ContactFieldId, type ContactFormSettings } from "./web-settings.js";

/** Where an enquiry is, in order. Open ones are the first three. */
export const STAGES = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "in_conversation", label: "In conversation" },
  { id: "won", label: "Won" },
  { id: "not_a_fit", label: "Not a fit" },
] as const;
export type Stage = (typeof STAGES)[number]["id"];
export const OPEN_STAGES: readonly Stage[] = ["new", "contacted", "in_conversation"];
/** Moving to one of these counts as the first reply (first_reply_at), if there wasn't one yet. */
export const REPLY_STAGES: readonly Stage[] = ["contacted", "in_conversation"];
export const isStage = (v: unknown): v is Stage => STAGES.some((s) => s.id === v);
export const stageLabel = (id: string): string => STAGES.find((s) => s.id === id)?.label ?? id;

/**
 * Why the contact form turned a message away as a likely bot, counted per day (contact_refusals) so the team
 * can see how much spam arrives (Enquiries dashboard). Counts only: nothing about the sender is kept.
 */
export const SPAM_REASONS = [
  { id: "trap", label: "Filled the hidden field" },
  { id: "too-fast", label: "Sent too quickly" },
  { id: "token", label: "Old, forged or missing page token" },
  { id: "origin", label: "Not sent from the website" },
  { id: "rate", label: "Too many from one connection" },
] as const;
export type SpamReason = (typeof SPAM_REASONS)[number]["id"];

/** The longest each part of a message may be, in characters. */
export const ENQUIRY_MAX: Record<ContactFieldId, number> = { name: 100, organisation: 150, email: 254, phone: 40, type: 40, message: 5000 };
/** Where a message came from (hidden fields the website's script fills): each at most this long. */
export const SOURCE_MAX = 200;
/** At most this many web addresses in one message: more is how most spam looks. */
export const MAX_LINKS = 3;

/** What a message says, as received (every value still to be checked). */
export type EnquiryInput = Partial<Record<ContactFieldId | "consent", unknown>>;
/** A message that passed the checks: the questions not shown are empty. */
export type CleanEnquiry = { name: string; organisation: string; email: string; phone: string; typeId: string; typeLabel: string; message: string };
export type EnquiryProblem = { field: ContactFieldId | "consent" | ""; message: string };

/** The message for a question left empty. The website's script uses the same words. */
export const missingMessage = (label: string): string => `Fill in “${label.replace(/[?:]\s*$/, "")}”.`;
export const EMAIL_MESSAGE = "Enter an email address like name@example.org.";
export const CONSENT_MESSAGE = "Tick the box so we can contact you about this.";
export const TYPE_MESSAGE = "Choose what it is about.";

const tidy = (v: unknown): string => (typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
const oneLine = (v: unknown): string => tidy(v).replace(/\s+/g, " ");
/** How many web addresses a text holds. */
export const linkCount = (v: string): number => (v.match(/(?:https?:\/\/|www\.)/gi) ?? []).length;

/** Checks a message against the form as it is set up. Returns the clean message, or every problem by field. */
export function checkEnquiry(form: ContactFormSettings, input: EnquiryInput): { ok: true; enquiry: CleanEnquiry } | { ok: false; problems: EnquiryProblem[] } {
  const problems: EnquiryProblem[] = [];
  const f = form.fields;
  const value = (id: Exclude<ContactFieldId, "type">): string => {
    if (!f[id].shown) return "";
    const v = id === "message" ? tidy(input[id]) : oneLine(input[id]);
    if (!v && f[id].required) problems.push({ field: id, message: missingMessage(f[id].label) });
    else if (v.length > ENQUIRY_MAX[id]) problems.push({ field: id, message: `Use at most ${ENQUIRY_MAX[id].toLocaleString("en")} characters.` });
    return v;
  };
  const name = value("name"), organisation = value("organisation"), email = value("email"), phone = value("phone"), message = value("message");
  if (email && email.length <= ENQUIRY_MAX.email && !isEmail(email)) problems.push({ field: "email", message: EMAIL_MESSAGE });
  if (phone && !/^[+()0-9 .\-/]{5,40}$/.test(phone)) problems.push({ field: "phone", message: "Enter a phone number with digits, like +254 700 000 000." });
  let typeId = "", typeLabel = "";
  if (f.type.shown) {
    const given = oneLine(input.type);
    const t = form.types.find((x) => x.id === given);
    if (t) { typeId = t.id; typeLabel = t.label; }
    else if (given || f.type.required) problems.push({ field: "type", message: TYPE_MESSAGE });
  }
  const consent = input.consent;
  if (!(consent === true || consent === "yes" || consent === "on" || consent === "true")) problems.push({ field: "consent", message: CONSENT_MESSAGE });
  if (linkCount(`${name} ${organisation} ${message}`) > MAX_LINKS) problems.push({ field: f.message.shown ? "message" : "", message: `Include at most ${MAX_LINKS} web addresses.` });
  return problems.length ? { ok: false, problems } : { ok: true, enquiry: { name, organisation, email, phone, typeId, typeLabel, message } };
}

/** A date to follow up on, as stored: "YYYY-MM-DD" (a real day), or null. Anything else is undefined. */
export function cleanDay(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(v + "T00:00:00Z");
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}
