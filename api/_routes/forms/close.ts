// POST /api/forms/close {id}                  - take a live form down now (team).
// POST /api/forms/close {id, closesAt: iso}   - close it automatically at that time (team).
// POST /api/forms/close {id, closesAt: null}  - cancel a scheduled close (team).
// POST /api/forms/close {id, open: true}      - put a closed form back up, clearing any schedule (team).
// A closed form takes no new answers and enumerator codes stop signing in. Interviews started on phones
// before it closed are still accepted when they arrive, so work done offline isn't lost.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { closedState } from "../../_lib/forms.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

export async function POST(request) {
  let body;
  try { body = await readJson(request, 5_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const id = String(body.id || "");
  const form = (await c.execute({ sql: "SELECT status, closed_at, closes_at FROM forms WHERE id = ?", args: [id] })).rows[0];
  if (!form) return error(404, "No form with that id.");
  const state = closedState(form);

  if (body.open === true) {
    if (!state.closed) return json({ ok: true, status: form.status, closesAt: form.closes_at || null });
    await c.execute({ sql: "UPDATE forms SET status = 'published', closed_at = NULL, closes_at = NULL WHERE id = ?", args: [id] });
    await logEvent(c, "info", "form reopened", { form: id, by: user.email });
    return json({ ok: true, status: "published", closesAt: null });
  }

  if (Object.hasOwn(body, "closesAt")) {
    if (state.closed) return error(409, "This form is already closed. Reopen it first.");
    if (body.closesAt === null || body.closesAt === "") {
      await c.execute({ sql: "UPDATE forms SET closes_at = NULL WHERE id = ?", args: [id] });
      await logEvent(c, "info", "form closing time cleared", { form: id, by: user.email });
      return json({ ok: true, status: form.status, closesAt: null });
    }
    const when = Date.parse(String(body.closesAt));
    if (Number.isNaN(when)) return error(400, "That closing time isn't a date and time.");
    if (when <= Date.now()) return error(400, "Pick a closing time in the future, or close the form now.");
    const iso = new Date(when).toISOString();
    await c.execute({ sql: "UPDATE forms SET closes_at = ? WHERE id = ?", args: [iso, id] });
    await logEvent(c, "info", "form closing time set", { form: id, closesAt: iso, by: user.email });
    return json({ ok: true, status: form.status, closesAt: iso });
  }

  if (state.closed) return json({ ok: true, status: "closed" });
  if (form.status !== "published") return error(409, "Only a live form can be closed. This one hasn't been published yet.");
  await c.execute({ sql: "UPDATE forms SET status = 'closed', closed_at = ? WHERE id = ?", args: [new Date().toISOString(), id] });
  await logEvent(c, "info", "form closed", { form: id, by: user.email });
  return json({ ok: true, status: "closed" });
}
