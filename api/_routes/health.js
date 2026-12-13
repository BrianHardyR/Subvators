// GET /api/health - confirms the database is reachable and the Vercel settings are present. Shows no data or secret values.
import { createHash } from "node:crypto";
import { db, tursoSettings } from "../_lib/db.js";
import { MIGRATIONS } from "../_lib/migrations.js";
import { json } from "../_lib/http.js";
import { setupProblems, setupWarnings, explainCrash } from "../_lib/setup.js";

function databaseId() {
  const t = tursoSettings();
  let where = t ? t.url : "file:" + (process.env.DATABASE_FILE || ".data/dev.db");
  try { where = new URL(where).host || where; } catch { /* keep as is */ }
  return createHash("sha256").update("db:" + where).digest("hex").slice(0, 8);
}

export async function GET() {
  const problems = setupProblems();
  try {
    const c = await db();
    const row = (await c.execute("SELECT MAX(id) AS v, MIN(applied_at) AS since FROM _migrations")).rows[0];
    // "databaseId" is a short fingerprint of the database address (never the address or token), so two
    // deployments can be compared: the same id means the same data. "since" is when it was first set up.
    return json({ ok: !problems.length, database: "reachable", databaseId: databaseId(), pinned: Boolean(tursoSettings()?.pinned), since: row.since, warnings: setupWarnings(), schema: Number(row.v), expected: MIGRATIONS.length, problems }, problems.length ? 503 : 200);
  } catch (err) {
    console.error("health check failed", err);
    return json({ ok: false, database: "unreachable", problems: problems.length ? problems : [explainCrash(err)] }, 503);
  }
}
