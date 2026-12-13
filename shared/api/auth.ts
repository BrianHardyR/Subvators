// Replies of /api/auth/*: signing in and out, who is signed in, changing your password.

export type Role = "admin" | "member";

/** The signed-in team member: POST /api/auth/login and GET /api/auth/me. */
export type SignedIn = { email: string; name: string; role: Role; mustReset: boolean };

/** POST /api/auth/password: the member again, now with their new password. */
export type PasswordReply = SignedIn & { ok: true; mustReset: false };

/** POST /api/auth/logout. */
export type LogoutReply = { ok: true };
