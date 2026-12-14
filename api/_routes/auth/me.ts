// GET /api/auth/me - who is signed in, what they can do (their scopes) and whether they must change their
// password, or 401. Any signed-in member.
import { db } from "../../_lib/db.js";
import { readSession } from "../../_lib/auth.js";
import { json, error } from "../../_lib/http.js";
import type { SignedIn } from "../../../shared/api/auth.js";

export async function GET(request: Request): Promise<Response> {
  const user = await readSession(request, await db());
  return user ? json(user satisfies SignedIn) : error(401, "Not signed in.");
}
