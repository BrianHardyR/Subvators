// Shared set-up for the API tests: a fresh database file per test file, and calls that go through the
// router exactly as Vercel sends them, so sign-in errors and the like are answered the same way.
import { after } from "node:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetForTests } from "../api/_lib/db.js";
import { GET, POST } from "../api/router.js";
import type { FormDefinition } from "../shared/form.js";

export const BASE = "https://subvators.test";
export const ADMIN_PASSWORD = "a long new admin passphrase";

/**
 * Points the API at a new, empty database for this test file and removes it afterwards.
 * Call it at the top of the file, before anything opens the database.
 */
export function useTestDatabase(name: string, env: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), `sv-${name}-`));
  process.env.DATABASE_FILE = join(dir, "test.db");
  process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.SUBVATORS_DATABASE_URL;
  Object.assign(process.env, env);
  resetForTests();
  after(() => { resetForTests(); rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

let ip = 1;
/** Each request comes from its own address, so rate limits don't trip across tests. */
const nextIp = (): string => `203.0.113.${(ip++ % 250) + 1}`;

export function postRequest(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}/api/${path}`, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp(), ...headers },
  });
}

export function getRequest(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}/api/${path}`, { headers: { "x-forwarded-for": nextIp(), ...headers } });
}

/** POST /api/<path> through the router, signed in with the given cookie ("" for nobody). */
export const post = (path: string, body: unknown, cookie = "", headers: Record<string, string> = {}): Promise<Response> =>
  POST(postRequest(path, body, cookie ? { cookie, ...headers } : headers));

/** GET /api/<path> through the router, signed in with the given cookie ("" for nobody). */
export const get = (path: string, cookie = "", headers: Record<string, string> = {}): Promise<Response> =>
  GET(getRequest(path, cookie ? { cookie, ...headers } : headers));

/** A reply's JSON body, as the shape the route promises (see shared/api). */
export const reply = async <T>(res: Response): Promise<T> => (await res.json()) as T;

/** An error reply's message. */
export const errorOf = async (res: Response): Promise<string> => (await reply<{ error: string }>(res)).error;

/** The session cookie a sign-in reply sets, ready to send back. */
export const cookieOf = (res: Response): string => (res.headers.get("set-cookie") || "").split(";")[0] ?? "";

/**
 * Signs in with the break-glass password and sets the admin's own password, as on a new site.
 * The password must be the one this file put in BREAKGLASS_PASSWORD. Returns the admin's cookie.
 */
export async function signInAdmin(breakglass: string): Promise<string> {
  const first = cookieOf(await post("auth/login", { email: "breakglass", password: breakglass }));
  const res = await post("auth/password", { current: breakglass, next: ADMIN_PASSWORD }, first);
  if (!res.ok) throw new Error(`Setting the admin password failed: ${await errorOf(res)}`);
  return cookieOf(res);
}

/** The REF-FMKK sample form Studio offers, as a starting point for test forms. */
export const sampleForm = (): FormDefinition =>
  JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url), "utf8")) as FormDefinition;
