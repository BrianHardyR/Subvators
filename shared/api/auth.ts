// Replies of /api/auth/*: signing in and out, who is signed in, changing your password.
import type { Scope } from "../scopes.js";

export type Role = "admin" | "member";

/**
 * The signed-in team member: POST /api/auth/login and GET /api/auth/me. `scopes` is everything they can
 * do (every scope for an admin; see shared/scopes.ts).
 */
export type SignedIn = { email: string; name: string; role: Role; scopes: Scope[]; mustReset: boolean };

/** POST /api/auth/password: the member again, now with their new password. */
export type PasswordReply = SignedIn & { ok: true; mustReset: false };

/** POST /api/auth/logout. */
export type LogoutReply = { ok: true };
