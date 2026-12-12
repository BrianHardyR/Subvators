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

export function clientKey(request) {
  const fwd = request.headers.get("x-forwarded-for") || "";
  return fwd.split(",")[0].trim() || "unknown";
}

export async function logEvent(client, level, message, detail) {
  try {
    await client.execute({ sql: "INSERT INTO app_log (level, message, detail) VALUES (?, ?, ?)", args: [level, message, detail ? JSON.stringify(detail).slice(0, 4000) : null] });
  } catch {
    // Logging must never break a request.
  }
}
