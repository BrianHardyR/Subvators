// Shared checks for the Studio AI endpoints: team sign-in with the scope the endpoint needs (forms for
// drafting, writing and translating questions; results for themes and explanations), and a daily cap on AI calls, for the team and per person.
import type { Client } from "@libsql/client";
import { db, one } from "./db.js";
import { requireUser, type User } from "./auth.js";
import type { Scope } from "../../shared/scopes.js";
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

// Sign-in is checked before the body is read, so nobody signed out can make the server read a large upload.
// Each person may use at most USER_SHARE of the team's DAILY_LIMIT, so one person (or one stolen session)
// can't use up the whole team's day.
export const USER_SHARE = Math.floor(DAILY_LIMIT / 2);

export async function aiRoute(request: Request, scope: Scope, limitBytes: number, run: (body: Body, ctx: AiContext) => Promise<Response>): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c, { scope });
  const body = await readJson(request, limitBytes);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const mine = "ai|" + user.email;
  const count = async (key: string): Promise<number> => Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND at > ?", [key, since]))?.n ?? 0);
  if (await count("ai") >= DAILY_LIMIT) return error(429, `The team has used today's ${DAILY_LIMIT} AI requests. Try again tomorrow.`);
  if (await count(mine) >= USER_SHARE) return error(429, `You've used your ${USER_SHARE} AI requests for today (half of the team's ${DAILY_LIMIT}). Try again tomorrow.`);
  await c.batch([{ sql: "INSERT INTO rate_events (key) VALUES ('ai')", args: [] }, { sql: "INSERT INTO rate_events (key) VALUES (?)", args: [mine] }], "write");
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
