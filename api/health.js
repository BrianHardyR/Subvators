// GET /api/health - confirms the database is reachable and up to date. Shows no data.
import { db } from "./_lib/db.js";
import { MIGRATIONS } from "./_lib/migrations.js";
import { json } from "./_lib/http.js";

export async function GET() {
  try {
    const c = await db();
    const row = (await c.execute("SELECT MAX(id) AS v FROM _migrations")).rows[0];
    return json({ ok: true, database: "reachable", schema: Number(row.v), expected: MIGRATIONS.length });
  } catch (err) {
    console.error("health check failed", err);
    return json({ ok: false, database: "unreachable" }, 503);
  }
}
