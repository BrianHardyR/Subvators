// Plain-language checks of the Vercel settings. Reports names only, never values.
import { tursoSettings } from "./db.js";
export function setupProblems() {
  const env = process.env;
  const problems = [];
  const turso = tursoSettings(env);
  if (env.VERCEL && !turso) {
    const seen = Object.keys(env).filter((k) => /TURSO|LIBSQL|DATABASE|DB_/i.test(k)).sort();
    problems.push(`No Turso database address is set for this ${env.VERCEL_ENV || ""} deployment. In Vercel, open Storage, select the Turso database, then Connect Project and tick this environment (Preview as well as Production), then redeploy. Database-related settings this deployment can see: ${seen.length ? seen.join(", ") : "none"}.`);
  }
  if (turso && !turso.tokenName) problems.push(`${turso.urlName} is set but no matching TURSO_AUTH_TOKEN was found.`);
  if (!env.SESSION_SECRET) problems.push("SESSION_SECRET is not set for this deployment.");
  else if (env.SESSION_SECRET.length < 32) problems.push(`SESSION_SECRET is ${env.SESSION_SECRET.length} characters; it needs at least 32.`);
  if (!env.BREAKGLASS_PASSWORD) problems.push("BREAKGLASS_PASSWORD is not set for this deployment.");
  else if (env.BREAKGLASS_PASSWORD.length < 16) problems.push(`BREAKGLASS_PASSWORD is ${env.BREAKGLASS_PASSWORD.length} characters; it needs at least 16.`);
  return problems;
}

// Turns a crash into a message someone without logs can act on.
export function explainCrash(err) {
  const problems = setupProblems();
  if (problems.length) return problems.join(" ") + " Settings changed in Vercel only apply after a redeploy.";
  const code = err && (err.code || (err.cause && err.cause.code));
  if (code) return `The database refused the request (${code}). Check the Turso integration is connected to this project.`;
  return "The server hit an unexpected error. Check /api/health.";
}
