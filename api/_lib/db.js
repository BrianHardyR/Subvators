// Database connection. On Vercel the Turso integration sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
// Locally, and in tests, a SQLite file is used instead (DATABASE_FILE, default .data/dev.db).
import { createClient } from "@libsql/client";
import { migrate } from "./migrations.js";

let client = null;
let ready = null;

// The Turso integration normally sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN, but Vercel lets an
// integration add a prefix when it is connected to a project (e.g. STORAGE_TURSO_DATABASE_URL).
// Accept any name ending in TURSO_DATABASE_URL (or LIBSQL_URL), with the matching token.
//
// The integration can give each deployment its own new database, so data seems to vanish after an
// update. SUBVATORS_DATABASE_URL and SUBVATORS_DATABASE_TOKEN, set by hand in Vercel, pin one fixed
// database and win over anything the integration sets ("pinned").
export function tursoSettings(env = process.env) {
  if (env.SUBVATORS_DATABASE_URL) {
    return { urlName: "SUBVATORS_DATABASE_URL", tokenName: env.SUBVATORS_DATABASE_TOKEN ? "SUBVATORS_DATABASE_TOKEN" : null, url: env.SUBVATORS_DATABASE_URL, authToken: env.SUBVATORS_DATABASE_TOKEN || undefined, pinned: true };
  }
  const urlName = ["TURSO_DATABASE_URL", ...Object.keys(env).sort()].find((k) => env[k] && /(^|_)(TURSO_DATABASE_URL|LIBSQL_URL)$/.test(k));
  if (!urlName) return null;
  const prefix = urlName.replace(/(TURSO_DATABASE_URL|LIBSQL_URL)$/, "");
  const tokenName = [prefix + "TURSO_AUTH_TOKEN", prefix + "LIBSQL_AUTH_TOKEN", "TURSO_AUTH_TOKEN", ...Object.keys(env).sort()].find((k) => env[k] && /(^|_)(TURSO|LIBSQL)_AUTH_TOKEN$/.test(k));
  return { urlName, tokenName: tokenName || null, url: env[urlName], authToken: tokenName ? env[tokenName] : undefined, pinned: false };
}

export function getClient() {
  if (client) return client;
  const turso = tursoSettings();
  if (turso) {
    client = createClient({ url: turso.url, authToken: turso.authToken });
  } else {
    if (process.env.VERCEL) throw new Error("TURSO_DATABASE_URL is not set for this deployment.");
    client = createClient({ url: "file:" + (process.env.DATABASE_FILE || ".data/dev.db") });
  }
  return client;
}

// Returns a client with every migration applied. Migrations run at most once per warm function.
export async function db() {
  const c = getClient();
  if (!ready) ready = migrate(c).catch((err) => { ready = null; throw err; });
  await ready;
  return c;
}

// Test helper: forget the cached client so a new DATABASE_FILE takes effect.
export function resetForTests() {
  if (client && client.close) client.close();
  client = null;
  ready = null;
}
