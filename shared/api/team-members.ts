// Replies of /api/team (members), /api/team/update and /api/team/backup. Admins only.
import type { Role } from "./auth.js";

export type Member = { email: string; name: string; role: Role; mustReset: boolean; disabled: boolean; breakglass: boolean };

/** GET /api/team. */
export type MembersReply = { you: string; members: Member[] };

/** POST /api/team: the new member, with a temporary password shown once. */
export type MemberAdded = { email: string; name: string; role: Role; temporaryPassword: string };

export type MemberAction = "reset" | "disable" | "enable" | "make-admin" | "make-member";
/** POST /api/team/update. "reset" also returns a new temporary password, shown once. */
export type MemberUpdated = { ok: true; email: string; action: MemberAction; temporaryPassword?: string };

/** GET /api/team/backup: what is stored, to check nothing went missing. */
export type BackupSummary = {
  forms: number;
  answers: number;
  testAnswers: number;
  firstAnswer: string | null;
  lastAnswer: string | null;
  since: string | null;
};

/** GET /api/team/backup?download=1: every table's rows (no password or code hashes). */
export type Backup = {
  kind: "subvators-backup";
  made: string;
  by: string;
  schema: number;
  tables: Record<string, Record<string, unknown>[]>;
};
