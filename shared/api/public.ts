// The public endpoints the phone form uses (no team sign-in).
import type { FormDefinition, Answers } from "../form.js";
import type { PrivacySettings } from "./team.js";

/** The form as phones get it. */
export type PublicForm = Pick<FormDefinition, "id" | "mode" | "languages" | "title" | "questions"> & {
  version: number; languageNames: Record<string, string>; intro: FormDefinition["intro"];
};
/** GET /api/public/form?id=...(&preview=N). closesAt: phones stop starting interviews after this. */
export type PublicFormReply = { form: PublicForm; preview: boolean; closesAt: string | null; privacy: PrivacySettings | null };
/** GET /api/public/form when the survey has closed (status 410). Nothing about the form is given away:
 *  a phone that has opened it before still has its title. */
export type PublicFormClosed = { error: string; closed: true };

/** POST /api/public/enumerator {form, code}: the token is sent as "Authorization: Bearer <token>". */
export type EnumeratorSignIn = { form: string; code: string };
export type EnumeratorSignedIn = { name: string; token: string };

/** POST /api/public/open {form, link} */
export type LinkOpen = { form: string; link?: string | null };
export type LinkOpened = { ok: true; counted: boolean };

/** POST /api/public/share-link {form}: an enumerator's own link (?l=code). */
export type EnumeratorLink = { code: string; name: string };

/** One saved interview as a phone sends it. */
export type SentResponse = {
  /** Made on the phone; resending the same uid is safe. */
  uid: string;
  version: number;
  lang?: string;
  started?: string;
  finished?: string;
  complete?: boolean;
  /** The phone's own location, when allowed (rounded on the server). */
  lat?: number;
  lng?: number;
  /** The tracked link's code (?l=), for respondents. */
  link?: string | null;
  answers: Answers;
};
/** POST /api/public/submit */
export type Submit = { form: string; responses: SentResponse[]; test?: boolean };
export type Submitted = { accepted: string[]; rejected: { uid: string; reason: string }[] };
