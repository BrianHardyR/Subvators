// GET /api/health - confirms the database is reachable and the Vercel settings are present. Shows no data or secret values.
// Anyone gets only whether it works and whether the setup needs fixing (the sign-in page says so on a first
// deployment); which settings are missing, the database's fingerprint, regions, set-up date and schema are
// for signed-in team members. When the database can't be used nobody can be signed in, so the reasons go
// to the server logs instead.
import { db, one, tursoSettings, databaseId, databaseRegion, wrongDatabase } from "../_lib/db.js";
import { MIGRATIONS } from "../_lib/migrations.js";
import { readSession } from "../_lib/auth.js";
import { json } from "../_lib/http.js";
import { setupProblems, setupWarnings, explainCrash } from "../_lib/setup.js";
import type { HealthReply } from "../../shared/api/health.js";

const hidden = (ok: boolean, setupProblem: boolean, status: number): Response => json({ ok, database: "hidden", setupProblem } satisfies HealthReply, status);

export async function GET(request: Request): Promise<Response> {
  const problems = setupProblems();
  const wrong = wrongDatabase();
  if (wrong) {
    console.error("health check: database refused.", wrong, ...problems);
    return hidden(false, true, 503);
  }
  try {
    const c = await db();
    const row = await one<{ v: number | null; since: string | null }>(c, "SELECT MAX(id) AS v, MIN(applied_at) AS since FROM _migrations");
    const status = problems.length ? 503 : 200;
    // A bad SESSION_SECRET makes reading the cookie fail: that counts as not signed in.
    const user = await readSession(request, c).catch(() => null);
    if (!user || user.mustReset) return hidden(!problems.length, problems.length > 0, status);
    // "databaseId" is a short fingerprint of the database address (never the address or token), so two
    // deployments can be compared: the same id means the same data. "since" is when it was first set up.
    return json({ ok: !problems.length, database: "reachable", databaseId: databaseId(), pinned: Boolean(tursoSettings()?.pinned), regions: { database: databaseRegion(), functions: process.env.VERCEL_REGION || "local" }, since: row?.since ?? null, warnings: setupWarnings(), schema: Number(row?.v), expected: MIGRATIONS.length, problems } satisfies HealthReply, status);
  } catch (err) {
    console.error("health check failed", err, explainCrash(err));
    return hidden(false, true, 503);
  }
}
