// The Vercel Hobby plan allows at most 12 functions per deployment; every file under api/ outside
// folders starting with "_" is one function. Everything goes through api/router.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

process.env.SESSION_SECRET ||= "test-secret-that-is-long-enough-1234567890";
const { routeFor, GET } = await import("../api/router.js");

type VercelJson = {
  cleanUrls?: boolean;
  rewrites: { source: string; destination: string }[];
  functions?: Record<string, { includeFiles?: string; excludeFiles?: string; maxDuration?: number }>;
};
const vercelJson = (): VercelJson => JSON.parse(readFileSync("vercel.json", "utf8")) as VercelJson;

function functions(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name.startsWith("_") || e.name.startsWith(".") ? [] : e.isDirectory() ? functions(join(dir, e.name)) : /\.(js|mjs|ts|py)$/.test(e.name) ? [join(dir, e.name)] : []);
}

test("the deployment stays within the Hobby plan's 12 functions", () => {
  const list = functions("api");
  assert.ok(list.length <= 12, list.join(", "));
});

test("vercel.json sends every /api address to the router", () => {
  const v = vercelJson();
  assert.ok(v.rewrites.some((r) => r.source === "/api/:path*" && r.destination === "/api/router?__path=:path*"));
});

test("the router finds handlers by rewritten or plain address", async () => {
  assert.ok(routeFor(new Request("https://x.test/api/router?__path=auth/login"))?.POST);
  assert.ok(routeFor(new Request("https://x.test/api/forms/publish"))?.POST);
  assert.ok(routeFor(new Request("https://x.test/api/router?__path=forms&x=1"))?.GET);
  assert.equal(routeFor(new Request("https://x.test/api/router?__path=_lib/db")), null);
  assert.equal((await GET(new Request("https://x.test/api/router?__path=nope"))).status, 404);
  assert.equal((await GET(new Request("https://x.test/api/router?__path=auth/login"))).status, 405);
});

test("Turso settings are found with or without a prefix", async () => {
  const { tursoSettings } = await import("../api/_lib/db.js");
  assert.equal(tursoSettings({}), null);
  assert.deepEqual(tursoSettings({ TURSO_DATABASE_URL: "libsql://a", TURSO_AUTH_TOKEN: "t" }), { urlName: "TURSO_DATABASE_URL", tokenName: "TURSO_AUTH_TOKEN", url: "libsql://a", authToken: "t", pinned: false });
  // A pinned database, set by hand, wins over whatever the integration sets.
  const pin = tursoSettings({ TURSO_DATABASE_URL: "libsql://per-deploy", TURSO_AUTH_TOKEN: "t", SUBVATORS_DATABASE_URL: "libsql://fixed", SUBVATORS_DATABASE_TOKEN: "f" });
  assert.ok(pin);
  assert.deepEqual([pin.url, pin.authToken, pin.pinned], ["libsql://fixed", "f", true]);
  const { setupWarnings } = await import("../api/_lib/setup.js");
  assert.equal(setupWarnings({ VERCEL: "1", VERCEL_ENV: "production", TURSO_DATABASE_URL: "libsql://a", TURSO_AUTH_TOKEN: "t" }).length, 1);
  assert.equal(setupWarnings({ VERCEL: "1", VERCEL_ENV: "production", SUBVATORS_DATABASE_URL: "libsql://a", SUBVATORS_DATABASE_TOKEN: "t" }).length, 0);
  const p = tursoSettings({ STORAGE_TURSO_DATABASE_URL: "libsql://b", STORAGE_TURSO_AUTH_TOKEN: "u" });
  assert.ok(p);
  assert.deepEqual([p.urlName, p.tokenName, p.url, p.authToken], ["STORAGE_TURSO_DATABASE_URL", "STORAGE_TURSO_AUTH_TOKEN", "libsql://b", "u"]);
});

test("the missing-database message names settings but never shows values", async () => {
  const { setupProblems } = await import("../api/_lib/setup.js");
  const saved = { ...process.env };
  try {
    for (const k of Object.keys(process.env)) if (/TURSO|LIBSQL/.test(k)) delete process.env[k];
    process.env.VERCEL = "1"; process.env.VERCEL_ENV = "preview"; process.env.MY_DATABASE_THING = "secret-value-xyz";
    const text = setupProblems().join(" ");
    assert.match(text, /preview deployment/);
    assert.match(text, /MY_DATABASE_THING/);
    assert.ok(!text.includes("secret-value-xyz"));
  } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});

test("with cleanUrls on, rewrites and the offline cache use clean addresses, never .html", () => {
  const v = vercelJson();
  assert.equal(v.cleanUrls, true);
  for (const r of v.rewrites) assert.ok(!/\.html$/.test(r.destination), r.destination);
  const sw = readFileSync("s/sw.js", "utf8");
  assert.ok(!sw.includes("index.html"), "Vercel redirects /s/index.html to /s, and a service worker can't serve a redirected page");
});

test("vercel.json stays within Vercel's limits (a longer excludeFiles fails the whole deployment)", async () => {
  const v = vercelJson();
  assert.ok(v.functions?.["api/router.ts"] && v.functions["api/search.ts"], "function settings name the .ts files");
  for (const [name, f] of Object.entries(v.functions || {})) {
    for (const k of ["includeFiles", "excludeFiles"] as const) { const v = f[k]; if (v) assert.ok(v.length <= 256, `${name} ${k} is ${v.length} characters; Vercel allows 256`); }
    if (f.maxDuration) assert.ok(f.maxDuration <= 300, `${name} maxDuration`);
  }
});

test("production refuses any database but the live one, so an update can't point at an empty one", async () => {
  const { wrongDatabase, databaseId, LIVE_DATABASE_ID } = await import("../api/_lib/db.js");
  const prod = { VERCEL: "1", VERCEL_ENV: "production", TURSO_DATABASE_URL: "libsql://brand-new-db.turso.io", TURSO_AUTH_TOKEN: "t" };
  assert.match(wrongDatabase(prod) ?? "", /different database/);
  assert.equal(wrongDatabase({ ...prod, VERCEL_ENV: "preview" }), null, "previews may use throwaway databases");
  assert.equal(wrongDatabase({ ...prod, SUBVATORS_DATABASE_ID: databaseId(prod) }), null);
  assert.equal(wrongDatabase({ ...prod, SUBVATORS_DATABASE_URL: "libsql://fixed.turso.io", SUBVATORS_DATABASE_TOKEN: "f" }), null, "a pinned database is always used");
  assert.match(LIVE_DATABASE_ID, /^[0-9a-f]{8}$/);
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  assert.ok(pkg.scripts["vercel-build"]?.startsWith("tsx api/_lib/deploy-guard.ts && "), "Vercel runs the database check first, before every deployment");
});

// Every Vue file, for the checks below.
const appFiles = (dir = "app"): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? appFiles(`${dir}/${d.name}`) : /\.(ts|vue)$/.test(d.name) ? [`${dir}/${d.name}`] : []);

test("TanStack Query is the one data layer: Studio through Vue Query, the old pages through the vendored copy", () => {
  // Studio (Vue): every request goes through app/lib/api.ts, and reads and changes through app/lib/query.ts.
  for (const f of appFiles()) if (f !== "app/lib/api.ts") assert.doesNotMatch(readFileSync(f, "utf8"), /\bfetch\(/, `${f} goes through app/lib/api.ts`);
  assert.match(readFileSync("app/lib/query.ts", "utf8"), /from "@tanstack\/vue-query"/);
  // Insights and the phone form until they move: the vendored query-core, loaded before the code using it.
  const lib = readFileSync("vendor/tanstack-query-core.min.js", "utf8");
  assert.match(lib, /^\/\*! @tanstack\/query-core 5\.108\.7 \| MIT/);
  assert.ok(existsSync("vendor/tanstack-query-core.LICENSE"));
  const pages: [page: string, user: string][] = [["insights/index.html", "/insights/data.js"], ["s/index.html", "/s/app.js"]];
  for (const [page, user] of pages) {
    const html = readFileSync(page, "utf8");
    const at = html.indexOf('src="/vendor/tanstack-query-core.min.js"');
    assert.ok(at > 0 && at < html.indexOf(`src="${user}"`), `${page} loads TanStack before ${user}`);
  }
  assert.match(readFileSync("s/sw.js", "utf8"), /"\/vendor\/tanstack-query-core\.min\.js"/, "the phone keeps the library for offline use");
  assert.ok(!/fetch\(\s*path/.test(readFileSync("insights/insights.js", "utf8")), "insights/insights.js goes through insights/data.js");
});
test("Studio, Insights and the phone form ask with our own modals, never the browser's pop-ups", () => {
  const files = [...appFiles(), "insights/insights.js", "insights/analysis.js", "s/app.js"];
  for (const f of files) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /(^|[^.\w])(window\.)?(confirm|prompt|alert)\(/m, f + " uses a browser pop-up");
  }
  assert.match(readFileSync("insights/index.html", "utf8"), /\/insights\/studio-parts\.js/, "Insights loads the modal helper Studio uses");
});
test("Search is in the nav bar on every Studio and Insights screen", () => {
  const nav = (html: string): string => (/<nav class="tabbar"[\s\S]*?<\/nav>/.exec(html) || [""])[0];
  const app = readFileSync("app/studio/App.vue", "utf8");
  assert.match(nav(app), /aria-keyshortcuts="\/"[^>]*@click="searching = true"/);
  assert.match(app, /route\.query\.search/, "/studio?search opens it");
  assert.match(nav(readFileSync("insights/index.html", "utf8")), /href="\/studio\?search"/);
});
