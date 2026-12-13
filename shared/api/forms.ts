// Replies of the /api/forms/* endpoints.
import type { FormDefinition, Mode } from "../form.js";

/** A plain success reply. */
export type Ok = { ok: true };

/** One enumerator assignment on a form. */
export type FormEnumerator = {
  id: string; name: string; person: string | null; active: boolean; personActive: boolean; responses: number; lastSent: string | null;
};
/** GET /api/forms/enumerators?form=... */
export type FormEnumerators = { enumerators: FormEnumerator[]; others: { id: string; name: string }[] };
/** POST /api/forms/enumerators {form, person} */
export type EnumeratorAssigned = { ok: true; id: string };
/** POST /api/forms/enumerators {form, name} (201). The code is shown once. */
export type EnumeratorIssued = { id: string | null; person: string; name: string; code: string };

/** A form's status: "closed" also once a scheduled closing time has passed. */
export type FormStatus = "draft" | "published" | "closed";

/** One row of GET /api/forms. */
export type FormSummary = {
  id: string; title: string; mode: Mode; status: FormStatus;
  /** When it closed, if it has. */
  closedAt: string | null;
  /** When it will close by itself, if set. */
  closesAt: string | null;
  latest: number; published: number | null; responses: number; complete: number; updated: string;
};
/** GET /api/forms */
export type FormsList = { forms: FormSummary[] };
/** POST /api/forms {definition}: saved as a draft (201 when new). */
export type FormSaved = { id: string; version: number; status: "draft"; warnings: string[] };
/** POST /api/forms or /api/forms/publish when the form has problems (400) or warnings (409). */
export type FormProblems = { error: string; errors?: string[]; warnings?: string[] };

export type FormVersion = { version: number; status: "draft" | "published"; by: string; at: string };
/** GET /api/forms/get?id=...&version=... */
export type FormDetail = {
  id: string; version: number; status: "draft" | "published"; definition: FormDefinition;
  errors: string[]; warnings: string[]; versions: FormVersion[];
};
/** POST /api/forms/publish */
export type FormPublished = { ok: true; id: string; version: number; status: "published" };
/** POST /api/forms/close */
export type FormClosed = { ok: true; status: FormStatus; closesAt?: string | null };

/** A tracked link on a form. personal: made for a team member's or an enumerator's own sharing. */
export type ShareLink = {
  id: string; name: string; active: boolean; opens: number; answers: number; created: string;
  personal: "member" | "enumerator" | null;
};
/** GET /api/forms/links?form=... The main link counts answers that came through no tracked link. */
export type FormLinks = { mode: Mode; main: { opens: number; answers: number }; links: ShareLink[] };
/** POST /api/forms/links {form, name} */
export type LinkMade = { ok: true; link: Pick<ShareLink, "id" | "name" | "active" | "opens" | "answers"> };
/** POST /api/forms/links {form, mine: true}, and the enumerator's /api/public/share-link. */
export type PersonalLink = { id: string; name: string };
export type MyLink = { ok: true; link: PersonalLink };
