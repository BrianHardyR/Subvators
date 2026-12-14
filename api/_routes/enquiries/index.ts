// GET /api/enquiries?stage=&type=&owner=&q= - the enquiries inbox ("enquiries" scope), newest first.
//   stage: one of the stages (shared/enquiries.ts); type: a kind's id; owner: a member's email, "me" or "none";
//   q: words in the name or organisation. counts gives, per stage, how many match the other filters.
import { all, db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json } from "../../_lib/http.js";
import { owners, summaryOf, typeLabels, type EnquiryRow } from "../../_lib/enquiries.js";
import { getWebSettings } from "../../_lib/website.js";
import { isStage, STAGES, type Stage } from "../../../shared/enquiries.js";
import type { EnquiriesList } from "../../../shared/api/enquiries.js";

const LIMIT = 300;

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c, { scope: "enquiries" });
  const p = new URL(request.url).searchParams;
  const where: string[] = [], args: string[] = [];
  const type = (p.get("type") || "").slice(0, 40);
  if (type) { where.push("type_id = ?"); args.push(type); }
  const owner = (p.get("owner") || "").slice(0, 254);
  if (owner === "none") where.push("owner_email IS NULL");
  else if (owner) { where.push("owner_email = ?"); args.push(owner === "me" ? user.email : owner); }
  const q = (p.get("q") || "").trim().slice(0, 100).toLowerCase();
  if (q) { where.push("(instr(lower(name), ?) > 0 OR instr(lower(organisation), ?) > 0)"); args.push(q, q); }
  const base = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const counted = await all<{ stage: Stage; n: number }>(c, `SELECT stage, COUNT(*) AS n FROM enquiries ${base} GROUP BY stage`, args);
  const counts = Object.fromEntries([["all", 0], ...STAGES.map((s) => [s.id, 0])]) as EnquiriesList["counts"];
  for (const r of counted) { counts[r.stage] = Number(r.n); counts.all += Number(r.n); }

  const stage = p.get("stage") || "";
  const listWhere = isStage(stage) ? (base ? `${base} AND stage = ?` : "WHERE stage = ?") : base;
  const listArgs = isStage(stage) ? [...args, stage] : args;
  const rows = await all<EnquiryRow>(c, `SELECT * FROM enquiries ${listWhere} ORDER BY created_at DESC, id LIMIT ${LIMIT + 1}`, listArgs);
  const labels = await typeLabels(c);

  // The form's kinds, then older ones that enquiries still carry (a kind removed from the form).
  const formTypes = (await getWebSettings(c)).settings.contactForm.types;
  const older = await all<{ type_id: string; type_label: string }>(c, "SELECT type_id, MAX(type_label) AS type_label FROM enquiries WHERE type_id <> '' GROUP BY type_id");
  const types = [...formTypes, ...older.filter((o) => !labels.has(o.type_id)).map((o) => ({ id: o.type_id, label: o.type_label }))];

  return json({ enquiries: rows.slice(0, LIMIT).map((r) => summaryOf(r, labels)), counts, types, owners: await owners(c), more: rows.length > LIMIT } satisfies EnquiriesList);
}
