// POST /api/public/open {form, link} - a phone opened a form's link for the first time. Counts one open
// for that tracked link (or the main link). Nothing about the phone or person is stored: the phone
// remembers it has been counted, and the server only adds one to a number.
import { db } from "../../_lib/db.js";
import { closedState } from "../../_lib/forms.js";
import { LINK_CODE } from "../../_lib/place.js";
import { json, error, readJson, clientKey } from "../../_lib/http.js";

const PER_HOUR = 60; // per connection; mobile networks share addresses, so generous

export async function POST(request) {
  let body;
  try { body = await readJson(request, 2_000); } catch (err) { return error(err.status || 400, err.message); }
  const formId = String(body.form || "");
  const link = LINK_CODE.test(String(body.link || "")) ? String(body.link) : null;
  const c = await db();
  const form = (await c.execute({ sql: "SELECT status, closed_at, closes_at FROM forms WHERE id = ?", args: [formId] })).rows[0];
  if (!form || form.status !== "published" || closedState(form).closed) return error(404, "This form isn't available.");
  const key = "open|" + clientKey(request);
  const since = new Date(Date.now() - 3600e3).toISOString();
  const n = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", args: [key, since] })).rows[0].n);
  if (n >= PER_HOUR) return json({ ok: true, counted: false });
  await c.execute({ sql: "INSERT INTO rate_events (key) VALUES (?)", args: [key] });
  const hit = link ? await c.execute({ sql: "UPDATE share_links SET opens = opens + 1 WHERE id = ? AND form_id = ? AND active = 1", args: [link, formId] }) : null;
  if (!hit || !hit.rowsAffected) await c.execute({ sql: "UPDATE forms SET opens = opens + 1 WHERE id = ?", args: [formId] });
  return json({ ok: true, counted: true });
}
