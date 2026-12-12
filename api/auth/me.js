// GET /api/auth/me - who is signed in, or 401.
import { readSession } from "../_lib/auth.js";
import { json, error } from "../_lib/http.js";

export async function GET(request) {
  const user = readSession(request);
  return user ? json(user) : error(401, "Not signed in.");
}
