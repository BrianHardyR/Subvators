// Shared checks for the Studio AI endpoints: team sign-in and a daily cap on AI calls.
import type { Client } from "@libsql/client";
import { db, one } from "./db.js";
import { requireUser, type User } from "./auth.js";
import { error, readJson, logEvent, type Body } from "./http.js";
import { AiError, DAILY_LIMIT } from "./ai.js";
import type { AiUsage } from "../../shared/api/ai.js";
import type { FormDefinition } from "../../shared/form.js";

// The form sent with a request for AI help, as the editor holds it. Only its outline is checked here: the
// AI result is checked with checkDefinition before anyone can save it.
export const isFormSent = (v: unknown): v is FormDefinition =>
  Boolean(v) && typeof v === "object" && Array.isArray((v as { questions?: unknown }).questions) && Array.isArray((v as { languages?: unknown }).languages);

export type AiContext = {
  c: Client;
  user: User;
  /** Records a finished AI call in the app log, with the tokens it used. */
  log: (what: string, usage: AiUsage, extra?: Record<string, unknown>) => Promise<void>;
};

export async function aiRoute(request: Request, limitBytes: number, run: (body: Body, ctx: AiContext) => Promise<Response>): Promise<Response> {
  const body = await readJson(request, limitBytes);
  const c = await db();
  const user = await requireUser(request, c);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const used = Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM rate_events WHERE key = 'ai' AND at > ?", [since]))?.n ?? 0);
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
