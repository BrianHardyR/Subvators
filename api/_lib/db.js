// Database connection. On Vercel the Turso integration sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
// Locally, and in tests, a SQLite file is used instead (DATABASE_FILE, default .data/dev.db).
import { createClient } from "@libsql/client";
import { migrate } from "./migrations.js";

let client = null;
let ready = null;

export function getClient() {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL;
  if (url) {
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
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
