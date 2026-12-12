// The Vercel Hobby plan allows at most 12 functions per deployment; every file under api/ outside
// folders starting with "_" is one function. Everything goes through api/router.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

process.env.SESSION_SECRET ||= "test-secret-that-is-long-enough-1234567890";
const { routeFor, GET } = await import("../api/router.js");

function functions(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name.startsWith("_") || e.name.startsWith(".") ? [] : e.isDirectory() ? functions(join(dir, e.name)) : /\.(js|mjs|ts|py)$/.test(e.name) ? [join(dir, e.name)] : []);
}

test("the deployment stays within the Hobby plan's 12 functions", () => {
  const list = functions("api");
  assert.ok(list.length <= 12, list.join(", "));
});

test("vercel.json sends every /api address to the router", () => {
  const v = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.ok(v.rewrites.some((r) => r.source === "/api/:path*" && r.destination === "/api/router?__path=:path*"));
});

test("the router finds handlers by rewritten or plain address", async () => {
  assert.ok(routeFor(new Request("https://x.test/api/router?__path=auth/login")).POST);
  assert.ok(routeFor(new Request("https://x.test/api/forms/publish")).POST);
  assert.ok(routeFor(new Request("https://x.test/api/router?__path=forms&x=1")).GET);
  assert.equal(routeFor(new Request("https://x.test/api/router?__path=_lib/db")), null);
  assert.equal((await GET(new Request("https://x.test/api/router?__path=nope"))).status, 404);
  assert.equal((await GET(new Request("https://x.test/api/router?__path=auth/login"))).status, 405);
});
