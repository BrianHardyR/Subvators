// GET /api/auth/me - who is signed in (including whether they must change their password), or 401.
import { db } from "../../_lib/db.js";
import { readSession } from "../../_lib/auth.js";
import { json, error } from "../../_lib/http.js";

export async function GET(request) {
  const user = await readSession(request, await db());
  return user ? json(user) : error(401, "Not signed in.");
}
