// GET  /api/forms/links?form=...              - the form's main link and tracked links, with opens and answers (forms)
// POST /api/forms/links {form, name}          - make a tracked link for a place the form is shared
// POST /api/forms/links {form, id, name?, active?} - rename, stop or restart a link
// POST /api/forms/links {form, mine: true}    - your own link ("Shared by <you>"), made on first use
// A stopped link still opens the form; its new answers count under the main link.
import { randomBytes } from "node:crypto";
import type { Client } from "@libsql/client";
import { all, db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { modeSql, usesLink } from "../../_lib/forms.js";
import { linkCode } from "../../_lib/place.js";
import { personalLink } from "../../_lib/links.js";
import { json, error, readJson, logEvent, messageOf } from "../../_lib/http.js";
import type { Mode } from "../../../shared/form.js";
import type { FormLinks, LinkMade, MyLink, Ok, ShareLink } from "../../../shared/api/forms.js";

const MAX_LINKS = 100;
const cleanName = (v: unknown): string => String(v || "").replace(/\s+/g, " ").trim().slice(0, 80);

// Names are what the dashboard shows, so two links on a form can't share one (ignoring case).
async function taken(c: Client, form: string, name: string, except = ""): Promise<boolean> {
  return Boolean(await one<{ 1: number }>(c, "SELECT 1 FROM share_links WHERE form_id = ? AND lower(name) = lower(?) AND id <> ?", [form, name, except]));
}
function formRow(c: Client, id: string): Promise<{ id: string; mode: Mode; opens: number } | undefined> {
  return one(c, `SELECT id, ${modeSql()} AS mode, opens FROM forms WHERE id = ?`, [id]);
}

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "forms" });
  const id = new URL(request.url).searchParams.get("form") || "";
  const f = await formRow(c, id);
  if (!f) return error(404, "No form with that id.");
  const counts = new Map((await all<{ link_id: string | null; n: number }>(c, `SELECT link_id, COUNT(*) AS n FROM responses
    WHERE form_id = ? AND is_test = 0 AND enumerator_id IS NULL GROUP BY link_id`, [id])).map((r) => [r.link_id, Number(r.n)]));
  const links = (await all<{ id: string; name: string; active: number; opens: number; created_at: string; sharer: string | null }>(c, "SELECT id, name, active, opens, created_at, sharer FROM share_links WHERE form_id = ? ORDER BY created_at", [id]))
    .map((l): ShareLink => ({ id: l.id, name: l.name, active: Boolean(Number(l.active)), opens: Number(l.opens), answers: counts.get(l.id) || 0, created: l.created_at,
      personal: l.sharer ? (l.sharer.startsWith("member:") ? "member" : "enumerator") : null }));
  return json({ mode: f.mode, main: { opens: Number(f.opens), answers: counts.get(null) || 0 }, links } satisfies FormLinks);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 5_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "forms" });
  const form = String(body.form || "");
  const f = await formRow(c, form);
  if (!f) return error(404, "No form with that id.");
  if (body.id) {
    const id = String(body.id);
    const row = await one<{ id: string }>(c, "SELECT id FROM share_links WHERE id = ? AND form_id = ?", [id, form]);
    if (!row) return error(404, "No such link.");
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return error(400, "Give the link a name.");
      if (await taken(c, form, name, id)) return error(409, `There's already a link called “${name}”. Give each place its own name.`);
      await c.execute({ sql: "UPDATE share_links SET name = ? WHERE id = ?", args: [name, id] });
    }
    if (body.active !== undefined) await c.execute({ sql: "UPDATE share_links SET active = ? WHERE id = ?", args: [body.active ? 1 : 0, id] });
    await logEvent(c, "info", "share link changed", { form, id, by: user.email });
    return json({ ok: true } satisfies Ok);
  }
  if (!usesLink(f.mode)) return error(400, "Only forms that respondents fill in themselves have links to share.");
  if (body.mine === true) {
    const link = await personalLink(c, { form, sharer: "member:" + user.email, name: user.name || user.email, by: user.email });
    return json({ ok: true, link } satisfies MyLink);
  }
  const name = cleanName(body.name);
  if (!name) return error(400, "Say where you'll share the link, for example “WhatsApp: Bidibidi leaders”.");
  if (await taken(c, form, name)) return error(409, `There's already a link called “${name}”. Give each place its own name.`);
  const n = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM share_links WHERE form_id = ?", [form]))?.n ?? 0);
  if (n >= MAX_LINKS) return error(400, `A form can have at most ${MAX_LINKS} links.`);
  for (let i = 0; i < 5; i++) {
    const id = linkCode(randomBytes(5));
    try {
      await c.execute({ sql: "INSERT INTO share_links (id, form_id, name, created_by) VALUES (?, ?, ?, ?)", args: [id, form, name, user.email] });
      await logEvent(c, "info", "share link made", { form, id, by: user.email });
      return json({ ok: true, link: { id, name, active: true, opens: 0, answers: 0 } } satisfies LinkMade);
    } catch (err) { if (!/UNIQUE|constraint/i.test(messageOf(err))) throw err; }
  }
  return error(500, "Couldn't make a link. Try again.");
}
