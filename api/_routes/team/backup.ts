// GET /api/team/backup          - admins: what is stored (counts and dates), to check nothing went missing
// GET /api/team/backup?download=1 - admins: a full copy of the forms, answers and enquiries (with their notes) as one JSON file
// Password and code hashes are never included. Restoring is done by whoever manages the database.
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, logEvent } from "../../_lib/http.js";
import type { Backup, BackupSummary } from "../../../shared/api/team-members.js";

const TABLES: Record<string, string> = {
  forms: "SELECT * FROM forms ORDER BY created_at",
  form_versions: "SELECT * FROM form_versions ORDER BY form_id, version",
  form_settings: "SELECT * FROM form_settings",
  responses: "SELECT * FROM responses ORDER BY rowid",
  enumerators: "SELECT id, form_id, name, active, created_at FROM enumerators",
  share_links: "SELECT * FROM share_links",
  enumerator_people: "SELECT id, name, active, created_by, created_at FROM enumerator_people",
  team_users: "SELECT email, name, role, disabled, created_by, created_at FROM team_users",
  enquiries: "SELECT * FROM enquiries ORDER BY created_at",
  enquiry_notes: "SELECT * FROM enquiry_notes ORDER BY id",
};

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c, { scope: "team" });
  const url = new URL(request.url);
  if (url.searchParams.get("download") === "1") {
    const schema = Number((await one<{ v: number }>(c, "SELECT MAX(id) AS v FROM _migrations"))?.v);
    const out: Backup = { kind: "subvators-backup", made: new Date().toISOString(), by: user.email, schema, tables: {} };
    for (const [name, sql] of Object.entries(TABLES)) out.tables[name] = (await c.execute(sql)).rows.map((r) => ({ ...r }));
    await logEvent(c, "info", "backup downloaded", { by: user.email });
    const day = out.made.slice(0, 10);
    return json(out, 200, { "content-disposition": `attachment; filename="subvators-backup-${day}.json"` });
  }
  const f = await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM forms");
  const r = await one<{ real: number | null; test: number | null; first: string | null; last: string | null }>(c,
    "SELECT SUM(is_test = 0) AS real, SUM(is_test = 1) AS test, MIN(CASE WHEN is_test = 0 THEN received_at END) AS first, MAX(CASE WHEN is_test = 0 THEN received_at END) AS last FROM responses");
  const s = await one<{ since: string | null }>(c, "SELECT MIN(applied_at) AS since FROM _migrations");
  const e = await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM enquiries");
  return json({ forms: Number(f?.n ?? 0), answers: Number(r?.real || 0), testAnswers: Number(r?.test || 0), firstAnswer: r?.first ?? null, lastAnswer: r?.last ?? null, since: s?.since ?? null, enquiries: Number(e?.n ?? 0) } satisfies BackupSummary);
}
