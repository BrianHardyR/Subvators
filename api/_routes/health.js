// GET /api/health - confirms the database is reachable and the Vercel settings are present. Shows no data or secret values.
import { db } from "../_lib/db.js";
import { MIGRATIONS } from "../_lib/migrations.js";
import { json } from "../_lib/http.js";
import { setupProblems, explainCrash } from "../_lib/setup.js";

export async function GET() {
  const problems = setupProblems();
  try {
    const c = await db();
    const row = (await c.execute("SELECT MAX(id) AS v FROM _migrations")).rows[0];
    return json({ ok: !problems.length, database: "reachable", schema: Number(row.v), expected: MIGRATIONS.length, problems }, problems.length ? 503 : 200);
  } catch (err) {
    console.error("health check failed", err);
    return json({ ok: false, database: "unreachable", problems: problems.length ? problems : [explainCrash(err)] }, 503);
  }
}
