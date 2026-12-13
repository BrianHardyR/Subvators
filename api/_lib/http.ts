import { createHmac } from "node:crypto";
import type { Client } from "@libsql/client";
// Small helpers shared by the API functions.

/** A request body or query value as sent: anything JSON can hold, checked before use. */
export type Body = Record<string, unknown>;
/** A route handler: one per HTTP method, exported as GET, POST, ... */
export type Handler = (request: Request) => Promise<Response>;

/** An error that carries the HTTP status to answer with. */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
/** The status an unknown thrown value should be answered with, and its message. */
export const statusOf = (err: unknown, fallback = 400): number => (err instanceof HttpError ? err.status : fallback);
export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Wraps a handler so a thrown HttpError is answered with its status and message. */
export const answerErrors = (handler: Handler): Handler => async (request) => {
  try {
    return await handler(request);
  } catch (err) {
    if (err instanceof HttpError) return error(err.status, err.message);
    throw err;
  }
};

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const error = (status: number, message: string): Response => json({ error: message }, status);

/** The request's JSON body, which must be an object. Throws HttpError (413 or 400). */
export async function readJson(request: Request, limit = 1_000_000): Promise<Body> {
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, "Request too large.");
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "Request body is not valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Request body must be a JSON object.");
  return value as Body;
}

// Cookies are marked Secure everywhere except plain-http local testing.
export const isSecure = (request: Request): boolean => new URL(request.url).protocol === "https:";

// The connection a request came from, for rate limits only. The IP address itself is never stored:
// it is replaced by a keyed hash (HMAC with SESSION_SECRET), which matches the same address again but
// can't be turned back into it. Rate-limit rows are deleted after a day (pruneRateRows).
export function clientKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const ip = (fwd.split(",")[0] ?? "").trim();
  if (!ip) return "unknown";
  return "h" + createHmac("sha256", "client-ip|" + (process.env.SESSION_SECRET || "local")).update(ip).digest("hex").slice(0, 24);
}

// Rate-limit rows older than a day are never needed (the longest window is an hour); records of
// events in the app log are kept for 180 days. Run now and then, from busy routes.
export async function pruneRateRows(client: Client): Promise<void> {
  if (Math.random() > 0.05) return;
  const day = new Date(Date.now() - 864e5).toISOString(), keep = new Date(Date.now() - 180 * 864e5).toISOString();
  try {
    await client.batch([
      { sql: "DELETE FROM rate_events WHERE at < ?", args: [day] },
      { sql: "DELETE FROM login_attempts WHERE at < ?", args: [day] },
      { sql: "DELETE FROM app_log WHERE at < ?", args: [keep] },
    ], "write");
  } catch { /* housekeeping must never break a request */ }
}

export async function logEvent(client: Client, level: "info" | "warn" | "error", message: string, detail?: unknown): Promise<void> {
  try {
    await client.execute({ sql: "INSERT INTO app_log (level, message, detail) VALUES (?, ?, ?)", args: [level, message, detail ? JSON.stringify(detail).slice(0, 4000) : null] });
  } catch {
    // Logging must never break a request.
  }
}
