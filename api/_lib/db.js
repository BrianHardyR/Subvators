// Database connection. On Vercel the Turso integration sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
// Locally, and in tests, a SQLite file is used instead (DATABASE_FILE, default .data/dev.db).
import { createHash } from "node:crypto";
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
  // Production on Vercel always uses the live database's address, with the integration's token. The
  // address alone opens nothing without a token. If the token can't open it, the build check stops the
  // deployment and the site stays as it was.
  if (env.VERCEL && env.VERCEL_ENV === "production" && !env.SUBVATORS_DATABASE_ID) {
    return { urlName: "LIVE_DATABASE_URL (in code)", tokenName: tokenName || null, url: LIVE_DATABASE_URL, authToken: tokenName ? env[tokenName] : undefined, pinned: "code" };
  }
  return { urlName, tokenName: tokenName || null, url: env[urlName], authToken: tokenName ? env[tokenName] : undefined, pinned: false };
}
export const LIVE_DATABASE_URL = "libsql://dpl-fca1nqvmd8nhtjvclfxszm-vercel-icfg-nuuy7n9xlzpazm2esclxdcdn.aws-eu-west-1.turso.io";

// A short fingerprint of the database address (never the address or the token), e.g. "5d73fa7e".
export function databaseId(env = process.env) {
  const t = tursoSettings(env);
  let where = t ? t.url : "file:" + (env.DATABASE_FILE || ".data/dev.db");
  try { where = new URL(where).host || where; } catch { /* keep as is */ }
  return createHash("sha256").update("db:" + where).digest("hex").slice(0, 8);
}

// The live site's database. The Turso integration can hand each deployment a new, empty database;
// production refuses any database other than this one (at build time and on every request), so an
// update can never point the site at an empty database. To move the site to another database on
// purpose, pin it with SUBVATORS_DATABASE_URL/TOKEN, or set SUBVATORS_DATABASE_ID to its fingerprint
// (shown as databaseId at /api/health), or change this value.
export const LIVE_DATABASE_ID = "5d73fa7e";

// Returns a reason the database must not be used, or null when it is fine.
export function wrongDatabase(env = process.env) {
  if (!env.VERCEL || env.VERCEL_ENV !== "production") return null;
  const t = tursoSettings(env);
  if (!t || t.pinned) return null;
  const want = env.SUBVATORS_DATABASE_ID || LIVE_DATABASE_ID;
  const got = databaseId(env);
  if (got === want) return null;
  return `This deployment was given a different database (${got}) from the live one (${want}), so it has been stopped from using it and nothing was lost. Pin the live database with SUBVATORS_DATABASE_URL and SUBVATORS_DATABASE_TOKEN in Vercel, then redeploy.`;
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
  const wrong = wrongDatabase();
  if (wrong) throw Object.assign(new Error(wrong), { code: "WRONG_DATABASE" });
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
