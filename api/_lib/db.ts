// Database connection. On Vercel the Turso integration sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
// Locally, and in tests, a SQLite file is used instead (DATABASE_FILE, default .data/dev.db).
import { createHash } from "node:crypto";
import { createClient, type Client, type InArgs } from "@libsql/client";
import { migrate } from "./migrations.js";

let client: Client | null = null;
let ready: Promise<number> | null = null;

export type { Client };
type Env = Record<string, string | undefined>;
export type TursoSettings = { urlName: string; tokenName: string | null; url: string; authToken: string | undefined; pinned: boolean };

// Rows come back from libsql untyped. These say what shape a query's rows have; the SQL decides it,
// so each call names the columns it selects.
/** Every row of a query, as the given shape. */
export async function all<T>(c: Client, sql: string, args: InArgs = []): Promise<T[]> {
  return (await c.execute({ sql, args })).rows as unknown as T[];
}
/** The first row of a query, or undefined. */
export async function one<T>(c: Client, sql: string, args: InArgs = []): Promise<T | undefined> {
  return (await c.execute({ sql, args })).rows[0] as unknown as T | undefined;
}

// The Turso integration normally sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN, but Vercel lets an
// integration add a prefix when it is connected to a project (e.g. STORAGE_TURSO_DATABASE_URL).
// Accept any name ending in TURSO_DATABASE_URL (or LIBSQL_URL), with the matching token.
//
// The integration can give each deployment its own new database, so data seems to vanish after an
// update. SUBVATORS_DATABASE_URL and SUBVATORS_DATABASE_TOKEN, set by hand in Vercel, pin one fixed
// database and win over anything the integration sets ("pinned").
export function tursoSettings(env: Env = process.env): TursoSettings | null {
  if (env.SUBVATORS_DATABASE_URL) {
    return { urlName: "SUBVATORS_DATABASE_URL", tokenName: env.SUBVATORS_DATABASE_TOKEN ? "SUBVATORS_DATABASE_TOKEN" : null, url: env.SUBVATORS_DATABASE_URL, authToken: env.SUBVATORS_DATABASE_TOKEN || undefined, pinned: true };
  }
  const urlName = ["TURSO_DATABASE_URL", ...Object.keys(env).sort()].find((k) => env[k] && /(^|_)(TURSO_DATABASE_URL|LIBSQL_URL)$/.test(k));
  const url = urlName ? env[urlName] : undefined;
  if (!urlName || !url) return null;
  const prefix = urlName.replace(/(TURSO_DATABASE_URL|LIBSQL_URL)$/, "");
  const tokenName = [prefix + "TURSO_AUTH_TOKEN", prefix + "LIBSQL_AUTH_TOKEN", "TURSO_AUTH_TOKEN", ...Object.keys(env).sort()].find((k) => env[k] && /(^|_)(TURSO|LIBSQL)_AUTH_TOKEN$/.test(k));
  return { urlName, tokenName: tokenName || null, url, authToken: tokenName ? env[tokenName] : undefined, pinned: false };
}

// A short fingerprint of the database address (never the address or the token), e.g. "5d73fa7e".
export function databaseId(env: Env = process.env): string {
  const t = tursoSettings(env);
  let where = t ? t.url : "file:" + (env.DATABASE_FILE || ".data/dev.db");
  try { where = new URL(where).host || where; } catch { /* keep as is */ }
  return createHash("sha256").update("db:" + where).digest("hex").slice(0, 8);
}

// Where the database is: the region in its Turso address ("aws-eu-west-1" is Ireland). Only the region
// part is returned, never the address or token. Older Turso addresses carry no region.
export function databaseRegion(env: Env = process.env): string {
  const t = tursoSettings(env);
  if (!t) return "local file";
  let host = "";
  try { host = new URL(t.url).host; } catch { return "unknown"; }
  const m = host.match(/\.((?:aws|gcp|azure)-[a-z0-9-]+)\.turso\.io$/);
  return m?.[1] ?? "not in the address";
}

// The live site's database. The Turso integration can hand each deployment a new, empty database;
// production refuses any database other than this one (at build time and on every request), so an
// update can never point the site at an empty database. To move the site to another database on
// purpose, pin it with SUBVATORS_DATABASE_URL/TOKEN, or set SUBVATORS_DATABASE_ID to its fingerprint
// (shown as databaseId at /api/health), or change this value.
export const LIVE_DATABASE_ID = "5d73fa7e";

// Returns a reason the database must not be used, or null when it is fine.
export function wrongDatabase(env: Env = process.env): string | null {
  if (!env.VERCEL || env.VERCEL_ENV !== "production") return null;
  const t = tursoSettings(env);
  if (!t || t.pinned) return null;
  const want = env.SUBVATORS_DATABASE_ID || LIVE_DATABASE_ID;
  const got = databaseId(env);
  if (got === want) return null;
  return `This deployment was given a different database (${got}) from the live one (${want}), so it has been stopped from using it and nothing was lost. Pin the live database with SUBVATORS_DATABASE_URL and SUBVATORS_DATABASE_TOKEN in Vercel, then redeploy.`;
}

export function getClient(): Client {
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
export async function db(): Promise<Client> {
  const wrong = wrongDatabase();
  if (wrong) throw Object.assign(new Error(wrong), { code: "WRONG_DATABASE" });
  const c = getClient();
  if (!ready) ready = migrate(c).catch((err) => { ready = null; throw err; });
  await ready;
  return c;
}

// Test helper: forget the cached client so a new DATABASE_FILE takes effect.
export function resetForTests(): void {
  client?.close();
  client = null;
  ready = null;
}
