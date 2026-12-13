// GET /api/health - confirms the database is reachable and the Vercel settings are present. Shows no data or secret values.
import { db, one, tursoSettings, databaseId, databaseRegion, wrongDatabase } from "../_lib/db.js";
import { MIGRATIONS } from "../_lib/migrations.js";
import { json } from "../_lib/http.js";
import { setupProblems, setupWarnings, explainCrash } from "../_lib/setup.js";
import type { HealthReply } from "../../shared/api/health.js";

export async function GET(): Promise<Response> {
  const problems = setupProblems();
  const wrong = wrongDatabase();
  if (wrong) return json({ ok: false, database: "refused", databaseId: databaseId(), problems: [...problems, wrong] } satisfies HealthReply, 503);
  try {
    const c = await db();
    const row = await one<{ v: number | null; since: string | null }>(c, "SELECT MAX(id) AS v, MIN(applied_at) AS since FROM _migrations");
    // "databaseId" is a short fingerprint of the database address (never the address or token), so two
    // deployments can be compared: the same id means the same data. "since" is when it was first set up.
    return json({ ok: !problems.length, database: "reachable", databaseId: databaseId(), pinned: Boolean(tursoSettings()?.pinned), regions: { database: databaseRegion(), functions: process.env.VERCEL_REGION || "local" }, since: row?.since ?? null, warnings: setupWarnings(), schema: Number(row?.v), expected: MIGRATIONS.length, problems } satisfies HealthReply, problems.length ? 503 : 200);
  } catch (err) {
    console.error("health check failed", err);
    return json({ ok: false, database: "unreachable", problems: problems.length ? problems : [explainCrash(err)] } satisfies HealthReply, 503);
  }
}
