// POST /api/public/enumerator {form, code} - an enumerator signs a phone in for one form; returns a token for sending.
import { db, one } from "../../_lib/db.js";
import { signToken } from "../../_lib/auth.js";
import { findByCode } from "../../_lib/enumerators.js";
import { json, error, readJson, clientKey, pruneRateRows } from "../../_lib/http.js";
import { closedState, type FormTimes } from "../../_lib/forms.js";
import type { EnumeratorSignedIn } from "../../../shared/api/public.js";

// Wrong codes in 15 minutes: per address, and per form from anywhere (guessing one form's codes from many
// addresses). The form's limit is high, so a field team's own slips never reach it; if wrong codes sent
// from elsewhere do, only new sign-ins wait: phones already signed in keep sending with their token.
const WINDOW_MINUTES = 15;
const MAX_FAILURES = 10;
const MAX_FORM_FAILURES = 60;

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 5_000);
  const form = String(body.form || "");
  const code = String(body.code || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!code) return error(400, "Enter your enumerator code.");
  if (code.length > 20) return error(401, "That code isn't valid for this form. Check it with your supervisor.");
  const c = await db();
  await pruneRateRows(c);
  const key = "enum|" + clientKey(request), formKey = "enum-form|" + form;
  const since = new Date(Date.now() - WINDOW_MINUTES * 60e3).toISOString();
  const failures = async (k: string): Promise<number> => Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?", [k, since]))?.n ?? 0);
  if (await failures(key) >= MAX_FAILURES || await failures(formKey) >= MAX_FORM_FAILURES) return error(429, `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.`);
  const f = await one<FormTimes>(c, "SELECT status, closed_at, closes_at FROM forms WHERE id = ?", [form]);
  if (closedState(f).closed) return error(410, "This form has closed. Check with your supervisor.");
  // One code per person works on every form they're assigned to; older form-only codes still work on theirs.
  // An unknown form has no codes to check, so it is refused without any hashing work.
  const hit = f ? await findByCode(c, form, code) : null;
  if (hit) return json({ name: hit.name, token: signToken({ kind: "enumerator", e: hit.id, f: form, k: hit.key }) } satisfies EnumeratorSignedIn);
  await c.batch((f ? [key, formKey] : [key]).map((k) => ({ sql: "INSERT INTO login_attempts (key) VALUES (?)", args: [k] })), "write");
  return error(401, "That code isn't valid for this form. Check it with your supervisor.");
}
