// GET  /api/forms/links?form=...              - the form's main link and tracked links, with opens and answers (team)
// POST /api/forms/links {form, name}          - make a tracked link for a place the form is shared
// POST /api/forms/links {form, id, name?, active?} - rename, stop or restart a link
// POST /api/forms/links {form, mine: true}    - your own link ("Shared by <you>"), made on first use
// A stopped link still opens the form; its new answers count under the main link.
import { randomBytes } from "node:crypto";
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { modeSql, usesLink } from "../../_lib/forms.js";
import { linkCode } from "../../_lib/place.js";
import { personalLink } from "../../_lib/links.js";
import { json, error, readJson, logEvent } from "../../_lib/http.js";

const MAX_LINKS = 100;
const cleanName = (v) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 80);

// Names are what the dashboard shows, so two links on a form can't share one (ignoring case).
async function taken(c, form, name, except = "") {
  return Boolean((await c.execute({ sql: "SELECT 1 FROM share_links WHERE form_id = ? AND lower(name) = lower(?) AND id <> ?", args: [form, name, except] })).rows[0]);
}
async function formRow(c, id) {
  return (await c.execute({ sql: `SELECT id, ${modeSql()} AS mode, opens FROM forms WHERE id = ?`, args: [id] })).rows[0];
}

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const id = new URL(request.url).searchParams.get("form") || "";
  const f = await formRow(c, id);
  if (!f) return error(404, "No form with that id.");
  const counts = new Map((await c.execute({ sql: `SELECT link_id, COUNT(*) AS n FROM responses
    WHERE form_id = ? AND is_test = 0 AND enumerator_id IS NULL GROUP BY link_id`, args: [id] })).rows.map((r) => [r.link_id, Number(r.n)]));
  const links = (await c.execute({ sql: "SELECT id, name, active, opens, created_at, sharer FROM share_links WHERE form_id = ? ORDER BY created_at", args: [id] })).rows
    .map((l) => ({ id: l.id, name: l.name, active: Boolean(Number(l.active)), opens: Number(l.opens), answers: counts.get(l.id) || 0, created: l.created_at,
      personal: l.sharer ? (l.sharer.startsWith("member:") ? "member" : "enumerator") : null }));
  return json({ mode: f.mode, main: { opens: Number(f.opens), answers: counts.get(null) || 0 }, links });
}

export async function POST(request) {
  let body;
  try { body = await readJson(request, 5_000); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const form = String(body.form || "");
  const f = await formRow(c, form);
  if (!f) return error(404, "No form with that id.");
  if (body.id) {
    const id = String(body.id);
    const row = (await c.execute({ sql: "SELECT id FROM share_links WHERE id = ? AND form_id = ?", args: [id, form] })).rows[0];
    if (!row) return error(404, "No such link.");
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return error(400, "Give the link a name.");
      if (await taken(c, form, name, id)) return error(409, `There's already a link called “${name}”. Give each place its own name.`);
      await c.execute({ sql: "UPDATE share_links SET name = ? WHERE id = ?", args: [name, id] });
    }
    if (body.active !== undefined) await c.execute({ sql: "UPDATE share_links SET active = ? WHERE id = ?", args: [body.active ? 1 : 0, id] });
    await logEvent(c, "info", "share link changed", { form, id, by: user.email });
    return json({ ok: true });
  }
  if (!usesLink(f.mode)) return error(400, "Only forms that respondents fill in themselves have links to share.");
  if (body.mine === true) {
    const link = await personalLink(c, { form, sharer: "member:" + user.email, name: user.name || user.email, by: user.email });
    return json({ ok: true, link });
  }
  const name = cleanName(body.name);
  if (!name) return error(400, "Say where you'll share the link, for example “WhatsApp: Bidibidi leaders”.");
  if (await taken(c, form, name)) return error(409, `There's already a link called “${name}”. Give each place its own name.`);
  const n = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM share_links WHERE form_id = ?", args: [form] })).rows[0].n);
  if (n >= MAX_LINKS) return error(400, `A form can have at most ${MAX_LINKS} links.`);
  for (let i = 0; i < 5; i++) {
    const id = linkCode(randomBytes(5));
    try {
      await c.execute({ sql: "INSERT INTO share_links (id, form_id, name, created_by) VALUES (?, ?, ?, ?)", args: [id, form, name, user.email] });
      await logEvent(c, "info", "share link made", { form, id, by: user.email });
      return json({ ok: true, link: { id, name, active: true, opens: 0, answers: 0 } });
    } catch (err) { if (!/UNIQUE|constraint/i.test(String(err.message))) throw err; }
  }
  return error(500, "Couldn't make a link. Try again.");
}
