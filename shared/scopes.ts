// What a team member can do in Studio: one list, used by the server (requireUser checks a route's scope)
// and by Studio (which pages, tabs and buttons a person sees, and the toggles on a member's page).
//
// Admins have every scope, always. A member has the scopes stored for them (team_users.scopes, a JSON
// array, migration 16); none stored means DEFAULT_SCOPES, which is what every member could do before
// scopes existed. "team" is the one scope a member can't be given: it comes only with the admin role, so
// there is still exactly one way to be an admin (make them one on their page).

export const SCOPES = [
  { id: "forms", label: "Forms", description: "Make, edit, publish and close forms; links, test answers, and assigning enumerators to forms." },
  { id: "results", label: "Results", description: "See Insights, downloads and AI themes, and search what people answered." },
  { id: "enumerators", label: "Enumerators", description: "Add, edit and remove enumerators and their codes." },
  { id: "website", label: "Website", description: "Change the public website's settings." },
  { id: "enquiries", label: "Enquiries", description: "See enquiries sent through the website." },
  { id: "enquiries.manage", label: "Work on enquiries", description: "Move enquiries on, give them an owner, add notes, delete and export. Includes seeing them." },
  { id: "team", label: "Team and setup", description: "Members and what they can do, the privacy notice and backups. Admins only." },
] as const;

export type Scope = (typeof SCOPES)[number]["id"];
export type ScopeInfo = (typeof SCOPES)[number];

/** What a member can do when nothing is stored for them (new members, and everyone from before scopes). */
export const DEFAULT_SCOPES: readonly Scope[] = ["forms", "results", "enumerators"];
/** Scopes that come only with the admin role. */
export const ADMIN_ONLY: readonly Scope[] = ["team"];
/** The scopes an admin can switch on or off for a member, in the order they are shown. */
export const MEMBER_SCOPES: readonly ScopeInfo[] = SCOPES.filter((s) => !ADMIN_ONLY.includes(s.id));
/** A scope that brings another with it. */
export const IMPLIES: Partial<Record<Scope, Scope>> = { "enquiries.manage": "enquiries" };

const ALL: readonly Scope[] = SCOPES.map((s) => s.id);
export const isScope = (v: unknown): v is Scope => typeof v === "string" && (ALL as readonly string[]).includes(v);
export const scopeInfo = (id: Scope): ScopeInfo => SCOPES.find((s) => s.id === id) ?? SCOPES[0];

/** Puts implied scopes in, drops repeats, and keeps the list's own order. */
function complete(list: readonly Scope[]): Scope[] {
  const set = new Set<Scope>(list);
  for (const s of list) { const more = IMPLIES[s]; if (more) set.add(more); }
  return ALL.filter((s) => set.has(s));
}

/**
 * Checks scopes sent by an admin for a member: a list of known ids other than the admin-only ones.
 * Returns the cleaned list (implied scopes added), or a sentence saying what is wrong.
 */
export function cleanScopes(input: unknown): Scope[] | string {
  if (!Array.isArray(input)) return "Send the scopes as a list.";
  for (const s of input) {
    if (!isScope(s)) return `There's no scope called “${String(s).slice(0, 40)}”.`;
    if (ADMIN_ONLY.includes(s)) return `${scopeInfo(s).label} comes only with the admin role. Make them an admin instead.`;
  }
  return complete(input as Scope[]);
}

/** Everything a person can do: every scope for an admin, else what is stored (stored JSON, or null for the defaults). */
export function effectiveScopes(role: string, stored: string | null | undefined): Scope[] {
  if (role === "admin") return [...ALL];
  if (stored == null) return [...DEFAULT_SCOPES];
  let list: unknown;
  try { list = JSON.parse(stored); } catch { return [...DEFAULT_SCOPES]; }
  // A damaged or older value never gives more: unknown and admin-only ids are dropped.
  return Array.isArray(list) ? complete(list.filter((s): s is Scope => isScope(s) && !ADMIN_ONLY.includes(s))) : [...DEFAULT_SCOPES];
}

/** Whether someone (with their effective scopes) may do something: any one of the scopes given is enough. */
export function can(who: { scopes: readonly Scope[] } | null | undefined, scope: Scope | readonly Scope[]): boolean {
  if (!who) return false;
  const wanted: readonly Scope[] = typeof scope === "string" ? [scope] : scope;
  return wanted.some((s) => who.scopes.includes(s));
}

/** A short line for lists: "Everything" for admins, else the labels of what they can do. */
export function scopeSummary(role: string, scopes: readonly Scope[]): string {
  if (role === "admin") return "Everything";
  // "Work on enquiries" already says they see them, so the implied scope isn't repeated.
  const shown = scopes.filter((s) => !scopes.some((t) => IMPLIES[t] === s));
  return shown.length ? shown.map((s) => scopeInfo(s).label).join(", ") : "Home only";
}
