// Plain-language checks of the Vercel settings. Reports names only, never values.
export function setupProblems() {
  const env = process.env;
  const problems = [];
  if (env.VERCEL && !env.TURSO_DATABASE_URL) problems.push("TURSO_DATABASE_URL is not set for this deployment. Connect the Turso integration to this project for Preview and Production, then redeploy.");
  if (env.TURSO_DATABASE_URL && !env.TURSO_AUTH_TOKEN) problems.push("TURSO_AUTH_TOKEN is not set for this deployment.");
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
