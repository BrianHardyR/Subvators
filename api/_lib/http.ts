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

/** A keyed hash (HMAC with SESSION_SECRET) for values that must match again but never be stored as they are. */
export const keyedHash = (purpose: string, value: string): string =>
  createHmac("sha256", purpose + "|" + (process.env.SESSION_SECRET || "local")).update(value).digest("hex").slice(0, 24);

// The connection a request came from, for rate limits only. The IP address itself is never stored:
// it is replaced by a keyed hash, which matches the same address again but can't be turned back into it.
// An IPv6 address counts by its /64 network, since one phone or home is usually given a whole /64 and
// could otherwise step past every limit by changing the rest of its address. Rate-limit rows are
// deleted after a day (pruneRateRows).
export function clientKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const ip = (fwd.split(",")[0] ?? "").trim();
  if (!ip) return "unknown";
  return "h" + keyedHash("client-ip", rateAddress(ip));
}

/** The part of an address rate limits count by: an IPv4 address whole, an IPv6 address by its /64. */
export function rateAddress(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (v4) return v4[1] ?? ip;
  const bare = ip.replace(/^\[|\](?::\d+)?$/g, "").replace(/%.*$/, "").toLowerCase();
  if (!bare.includes(":") || !/^[0-9a-f:.]+$/.test(bare)) return ip;
  const groups = (part: string): string[] => (part ? part.split(":").flatMap((g) => (g.includes(".") ? ["0", "0"] : [g])) : []);
  const halves = bare.split("::");
  if (halves.length > 2) return ip;
  const head = groups(halves[0] ?? ""), tail = halves.length === 2 ? groups(halves[1] ?? "") : [];
  const all = halves.length === 2 ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return all.slice(0, 4).map((g) => (parseInt(g || "0", 16) || 0).toString(16)).join(":") + "::/64";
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
      { sql: "DELETE FROM contact_refusals WHERE day < ?", args: [keep.slice(0, 10)] },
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
