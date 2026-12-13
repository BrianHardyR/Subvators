// POST /api/auth/logout - ends the team session on every device: the cookie is cleared here, and the
// session version is bumped so a copied or forgotten cookie stops working too.
import { db } from "../../_lib/db.js";
import { clearSessionCookie, readSession } from "../../_lib/auth.js";
import { json, isSecure } from "../../_lib/http.js";
import type { LogoutReply } from "../../../shared/api/auth.js";

export async function POST(request: Request): Promise<Response> {
  try {
    const c = await db();
    const user = await readSession(request, c);
    if (user) await c.execute({ sql: "UPDATE team_users SET pw_version = pw_version + 1 WHERE email = ?", args: [user.email] });
  } catch (err) {
    console.error("sign-out could not end the session on the server", err);
  }
  return json({ ok: true } satisfies LogoutReply, 200, { "set-cookie": clearSessionCookie(isSecure(request)) });
}
