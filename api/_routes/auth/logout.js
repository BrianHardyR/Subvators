// POST /api/auth/logout - ends the team session.
import { clearSessionCookie } from "../../_lib/auth.js";
import { json, isSecure } from "../../_lib/http.js";

export async function POST(request) {
  return json({ ok: true }, 200, { "set-cookie": clearSessionCookie(isSecure(request)) });
}
