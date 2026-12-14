// Replies of /api/team (members), /api/team/update and /api/team/backup. Admins only (the "team" scope).
import type { Role } from "./auth.js";
import type { Scope } from "../scopes.js";

/** A team member. `scopes` is what they can do: every scope for an admin, else theirs or the defaults. */
export type Member = { email: string; name: string; role: Role; scopes: Scope[]; mustReset: boolean; disabled: boolean; breakglass: boolean };

/** GET /api/team. */
export type MembersReply = { you: string; members: Member[] };

/** POST /api/team: the new member, with a temporary password shown once. */
export type MemberAdded = { email: string; name: string; role: Role; temporaryPassword: string };

export type MemberAction = "reset" | "disable" | "enable" | "make-admin" | "make-member" | "scopes";
/**
 * POST /api/team/update. "reset" also returns a new temporary password, shown once; "scopes" (sent with
 * `scopes`, a list of scope ids) returns what the member can now do.
 */
export type MemberUpdated = { ok: true; email: string; action: MemberAction; temporaryPassword?: string; scopes?: Scope[] };

/** GET /api/team/backup: what is stored, to check nothing went missing. */
export type BackupSummary = {
  forms: number;
  answers: number;
  testAnswers: number;
  firstAnswer: string | null;
  lastAnswer: string | null;
  since: string | null;
  /** Messages sent with the website's contact form (Team › Enquiries). */
  enquiries: number;
};

/** GET /api/team/backup?download=1: every table's rows (no password or code hashes). */
export type Backup = {
  kind: "subvators-backup";
  made: string;
  by: string;
  schema: number;
  tables: Record<string, Record<string, unknown>[]>;
};
