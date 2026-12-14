// GET /api/health - confirms the database is reachable and the Vercel settings are present. Shows no data or secret values.
// Anyone gets whether it works and what is missing from the setup (the sign-in page shows that on a first
// deployment); the database's fingerprint, regions, set-up date and schema are for signed-in team members.
import { db, one, tursoSettings, databaseId, databaseRegion, wrongDatabase } from "../_lib/db.js";
import { MIGRATIONS } from "../_lib/migrations.js";
import { readSession } from "../_lib/auth.js";
import { json } from "../_lib/http.js";
import { setupProblems, setupWarnings, explainCrash } from "../_lib/setup.js";
import type { HealthReply } from "../../shared/api/health.js";

export async function GET(request: Request): Promise<Response> {
  const problems = setupProblems();
  const wrong = wrongDatabase();
  if (wrong) return json({ ok: false, database: "refused", databaseId: databaseId(), problems: [...problems, wrong] } satisfies HealthReply, 503);
  try {
    const c = await db();
    const row = await one<{ v: number | null; since: string | null }>(c, "SELECT MAX(id) AS v, MIN(applied_at) AS since FROM _migrations");
    const status = problems.length ? 503 : 200;
    // A bad SESSION_SECRET makes reading the cookie fail: that counts as not signed in.
    const user = await readSession(request, c).catch(() => null);
    if (!user || user.mustReset) return json({ ok: !problems.length, database: "hidden", problems } satisfies HealthReply, status);
    // "databaseId" is a short fingerprint of the database address (never the address or token), so two
    // deployments can be compared: the same id means the same data. "since" is when it was first set up.
    return json({ ok: !problems.length, database: "reachable", databaseId: databaseId(), pinned: Boolean(tursoSettings()?.pinned), regions: { database: databaseRegion(), functions: process.env.VERCEL_REGION || "local" }, since: row?.since ?? null, warnings: setupWarnings(), schema: Number(row?.v), expected: MIGRATIONS.length, problems } satisfies HealthReply, status);
  } catch (err) {
    console.error("health check failed", err);
    return json({ ok: false, database: "unreachable", problems: problems.length ? problems : [explainCrash(err)] } satisfies HealthReply, 503);
  }
}
