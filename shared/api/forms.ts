// Replies of the /api/forms/* endpoints.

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
