// Replies of the team endpoints: privacy settings and the field team (enumerators) roster.

/** The privacy notice settings an admin sets; also what the phone form shows (GET /api/public/form). */
export type PrivacySettings = {
  /** Who is responsible for the answers (the data controller). Empty until set up. */
  controller: string;
  /** Where respondents ask to see, correct or delete their answers. */
  contact: string;
  /** Answers older than this are deleted; null keeps them until the team deletes them. */
  retentionMonths: number | null;
  /** Optional extra text added to the notice. */
  notice: string;
};
export type PrivacyInfo = PrivacySettings & { updatedBy: string | null; updatedAt: string | null };

/** The result of one retention run: answers past the retention period, and "Not a fit" enquiries past theirs. */
export type RetentionRun = { deleted: number; enquiries?: number; before?: string; skipped?: string; error?: string };
/** What the last retention run recorded (before is null when answers are kept until the team deletes them). */
export type LastRetentionRun = { at: string; deleted: number; before: string | null; enquiries?: number };

/** GET /api/team/privacy */
export type PrivacyReply = { privacy: PrivacyInfo; choices: number[]; wouldDelete?: number; lastRun: LastRetentionRun | null };
/** POST /api/team/privacy */
export type PrivacySaved = { ok: true; privacy: PrivacyInfo; deleted: number };
/** POST /api/team/privacy when the new retention period would delete answers at once (status 409). */
export type PrivacyNeedsConfirm = { error: string; needsConfirm: true; wouldDelete: number };

/** A form that enumerators collect answers for (mode "interviewer" or "both"). */
export type CodeForm = { id: string; title: string; mode: string; status: string };
/** One person on the field team, with the forms they're assigned to. */
export type FieldPerson = {
  id: string; name: string; active: boolean; created: string; last: string | null; responses: number;
  forms: { id: string; title: string; active: boolean; responses: number }[];
};
/** A form-only code from before the team list. */
export type OlderCode = { id: string; name: string; form: string; title: string; active: boolean; responses: number };
/** GET /api/enumerators */
export type FieldTeam = { people: FieldPerson[]; older: OlderCode[]; forms: CodeForm[] };
/** POST /api/enumerators: adding someone (201) or moving an older code onto the list. The code is shown once. */
export type PersonAdded = { person: { id: string; name: string }; code: string; forms?: number };
/** POST /api/enumerators {id, newCode: true} */
export type CodeReplaced = { ok: true; code: string; name: string };
