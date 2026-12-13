// GET /api/team/backup          - admins: what is stored (counts and dates), to check nothing went missing
// GET /api/team/backup?download=1 - admins: a full copy of the forms and answers as one JSON file
// Password and code hashes are never included. Restoring is done by whoever manages the database.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error, logEvent } from "../../_lib/http.js";

const TABLES = {
  forms: "SELECT * FROM forms ORDER BY created_at",
  form_versions: "SELECT * FROM form_versions ORDER BY form_id, version",
  form_settings: "SELECT * FROM form_settings",
  responses: "SELECT * FROM responses ORDER BY rowid",
  enumerators: "SELECT id, form_id, name, active, created_at FROM enumerators",
  share_links: "SELECT * FROM share_links",
  enumerator_people: "SELECT id, name, active, created_by, created_at FROM enumerator_people",
  team_users: "SELECT email, name, role, disabled, created_by, created_at FROM team_users",
};

export async function GET(request) {
  const c = await db();
  const { user, fail } = await requireUser(request, c, { admin: true });
  if (fail) return error(...fail);
  const url = new URL(request.url);
  if (url.searchParams.get("download") === "1") {
    const out = { kind: "subvators-backup", made: new Date().toISOString(), by: user.email, schema: null, tables: {} };
    out.schema = Number((await c.execute("SELECT MAX(id) AS v FROM _migrations")).rows[0].v);
    for (const [name, sql] of Object.entries(TABLES)) out.tables[name] = (await c.execute(sql)).rows.map((r) => ({ ...r }));
    await logEvent(c, "info", "backup downloaded", { by: user.email });
    const day = out.made.slice(0, 10);
    return json(out, 200, { "content-disposition": `attachment; filename="subvators-backup-${day}.json"` });
  }
  const one = async (sql) => (await c.execute(sql)).rows[0];
  const f = await one("SELECT COUNT(*) AS n FROM forms");
  const r = await one("SELECT SUM(is_test = 0) AS real, SUM(is_test = 1) AS test, MIN(CASE WHEN is_test = 0 THEN received_at END) AS first, MAX(CASE WHEN is_test = 0 THEN received_at END) AS last FROM responses");
  const s = await one("SELECT MIN(applied_at) AS since FROM _migrations");
  return json({ forms: Number(f.n), answers: Number(r.real || 0), testAnswers: Number(r.test || 0), firstAnswer: r.first, lastAnswer: r.last, since: s.since });
}
