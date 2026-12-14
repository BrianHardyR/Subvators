// Plain-language checks of the Vercel settings. Reports names only, never values, and only to the team
// (Team › Connections) and the server logs: /api/health tells anyone else just that something needs fixing.
import { tursoSettings } from "./db.js";
export function setupProblems(): string[] {
  const env = process.env;
  const problems: string[] = [];
  const turso = tursoSettings(env);
  if (env.VERCEL && !turso) {
    const seen = Object.keys(env).filter((k) => /TURSO|LIBSQL|DATABASE|DB_/i.test(k)).sort();
    problems.push(`No Turso database address is set for this ${env.VERCEL_ENV || ""} deployment. In Vercel, open Storage, select the Turso database, then Connect Project and tick this environment (Preview as well as Production), then redeploy. Database-related settings this deployment can see: ${seen.length ? seen.join(", ") : "none"}.`);
  }
  if (turso && !turso.tokenName) problems.push(`${turso.urlName} is set but no matching ${turso.pinned ? "SUBVATORS_DATABASE_TOKEN" : "TURSO_AUTH_TOKEN"} was found.`);
  if (!env.SESSION_SECRET) problems.push("SESSION_SECRET is not set for this deployment.");
  else if (env.SESSION_SECRET.length < 32) problems.push(`SESSION_SECRET is ${env.SESSION_SECRET.length} characters; it needs at least 32.`);
  if (!env.BREAKGLASS_PASSWORD) problems.push("BREAKGLASS_PASSWORD is not set for this deployment.");
  else if (env.BREAKGLASS_PASSWORD.length < 16) problems.push(`BREAKGLASS_PASSWORD is ${env.BREAKGLASS_PASSWORD.length} characters; it needs at least 16.`);
  return problems;
}

// Not blocking, but worth fixing: shown to admins on the Team tab and to the team at /api/health.
export function setupWarnings(env: Record<string, string | undefined> = process.env): string[] {
  const turso = tursoSettings(env);
  if (env.VERCEL && env.VERCEL_ENV === "production" && turso && !turso.pinned) {
    return [`The database isn't pinned, so the Turso integration may give each deployment a new, empty database and forms and answers seem to vanish after an update. In Turso, pick the database to keep and create a token for it. Then in Vercel, under Settings, Environment Variables, add SUBVATORS_DATABASE_URL (its libsql:// address) and SUBVATORS_DATABASE_TOKEN for Production, and redeploy. This deployment currently uses ${turso.urlName}.`];
  }
  return [];
}

// Turns a crash into a message someone without logs can act on.
// libsql errors carry a code, on the error itself or on its cause.
const errorCode = (err: unknown): string | null => {
  if (!err || typeof err !== "object") return null;
  const own = "code" in err ? err.code : undefined;
  if (typeof own === "string" && own) return own;
  return "cause" in err ? errorCode(err.cause) : null;
};

export function explainCrash(err: unknown): string {
  const problems = setupProblems();
  if (problems.length) return problems.join(" ") + " Settings changed in Vercel only apply after a redeploy.";
  const code = errorCode(err);
  if (code) return `The database refused the request (${code}). Check the Turso integration is connected to this project.`;
  return "The server hit an unexpected error. Check the website's logs in Vercel.";
}
