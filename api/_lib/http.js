import { createHmac } from "node:crypto";
// Small helpers shared by the API functions.
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const error = (status, message) => json({ error: message }, status);

export async function readJson(request, limit = 1_000_000) {
  const text = await request.text();
  if (text.length > limit) throw Object.assign(new Error("Request too large."), { status: 413 });
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error("Request body is not valid JSON."), { status: 400 });
  }
}

// Cookies are marked Secure everywhere except plain-http local testing.
export const isSecure = (request) => new URL(request.url).protocol === "https:";

// The connection a request came from, for rate limits only. The IP address itself is never stored:
// it is replaced by a keyed hash (HMAC with SESSION_SECRET), which matches the same address again but
// can't be turned back into it. Rate-limit rows are deleted after a day (pruneRateRows).
export function clientKey(request) {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim();
  if (!ip) return "unknown";
  return "h" + createHmac("sha256", "client-ip|" + (process.env.SESSION_SECRET || "local")).update(ip).digest("hex").slice(0, 24);
}

// Rate-limit rows older than a day are never needed (the longest window is an hour); records of
// events in the app log are kept for 180 days. Run now and then, from busy routes.
export async function pruneRateRows(client) {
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

export async function logEvent(client, level, message, detail) {
  try {
    await client.execute({ sql: "INSERT INTO app_log (level, message, detail) VALUES (?, ?, ?)", args: [level, message, detail ? JSON.stringify(detail).slice(0, 4000) : null] });
  } catch {
    // Logging must never break a request.
  }
}
