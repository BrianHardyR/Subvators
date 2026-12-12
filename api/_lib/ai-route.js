// Shared checks for the Studio AI endpoints: team sign-in and a daily cap on AI calls.
import { db } from "./db.js";
import { requireUser } from "./auth.js";
import { error, readJson, logEvent } from "./http.js";
import { AiError, DAILY_LIMIT } from "./ai.js";

export async function aiRoute(request, limitBytes, run) {
  let body;
  try { body = await readJson(request, limitBytes); } catch (err) { return error(err.status || 400, err.message); }
  const c = await db();
  const { user, fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const used = Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM rate_events WHERE key = 'ai' AND at > ?", args: [since] })).rows[0].n);
  if (used >= DAILY_LIMIT) return error(429, `The team has used today's ${DAILY_LIMIT} AI requests. Try again tomorrow.`);
  await c.execute("INSERT INTO rate_events (key) VALUES ('ai')");
  try {
    return await run(body, { c, user, log: (what, usage, extra = {}) => logEvent(c, "info", what, { by: user.email, ...usage, ...extra }) });
  } catch (err) {
    if (err instanceof AiError) {
      await logEvent(c, "warn", "AI request failed", { by: user.email, reason: err.message });
      return error(err.status, err.message);
    }
    throw err;
  }
}
