// Runs as Vercel's build step (npm run vercel-build). A production deployment that would use a
// different or empty database fails here, so it never goes live and the site stays on the last
// good deployment with its data. Preview deployments are not checked (they may use throwaway data).
import { createClient } from "@libsql/client";
import { tursoSettings, databaseId, wrongDatabase, LIVE_DATABASE_ID } from "./db.js";
import { messageOf } from "./http.js";

const env = process.env;
const stop = (why: string): never => { console.error("\n✖ Deployment stopped to protect the live data.\n  " + why + "\n"); process.exit(1); };

if (env.VERCEL_ENV !== "production") {
  console.log(`Database check skipped for a ${env.VERCEL_ENV || "local"} build.`);
  process.exit(0);
}
const t = tursoSettings(env);
if (!t) throw stop("No database settings reached the build. Connect the Turso database to Production, or set SUBVATORS_DATABASE_URL and SUBVATORS_DATABASE_TOKEN.");
const wrong = wrongDatabase({ ...env, VERCEL: env.VERCEL || "1" });
if (wrong) stop(wrong);

try {
  const c = createClient({ url: t.url, authToken: t.authToken });
  const count = async (sql: string): Promise<number> => Number((await c.execute(sql)).rows[0]?.["n"] ?? 0);
  const tables = (await c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r["name"]));
  if (!tables.includes("_migrations") || !tables.includes("team_users")) stop(`The database (${databaseId(env)}) is empty: it has never been set up. The live database has the team and forms.`);
  const team = await count("SELECT COUNT(*) AS n FROM team_users");
  if (!team) stop(`The database (${databaseId(env)}) has no team accounts, so nobody could sign in after this update.`);
  const forms = await count("SELECT COUNT(*) AS n FROM forms");
  const answers = await count("SELECT COUNT(*) AS n FROM responses");
  console.log(`✓ Database check passed: ${databaseId(env)}${t.pinned ? " (pinned)" : " (expected " + (env.SUBVATORS_DATABASE_ID || LIVE_DATABASE_ID) + ")"}, ${team} team accounts, ${forms} forms, ${answers} answers.`);
} catch (err) {
  stop(`Couldn't reach the database to check it (${err && typeof err === "object" && "code" in err && err.code ? String(err.code) : messageOf(err)}).`);
}
