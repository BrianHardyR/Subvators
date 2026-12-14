// Builds the site into dist/, which Vercel serves. The Vue pages in app/ are built by Vite. Until every
// page has moved to Vue, the remaining old pages are copied as they are (OLD_PAGES shrinks to nothing).
// Runs as part of `npm run vercel-build`; lives in app/ because .vercelignore leaves scripts/ out of deploys.
import { cp, rm, mkdir, readdir, copyFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { build } from "vite";
import { appRoot, pages } from "./pages.js";

const site = resolve(appRoot, "..");
// SV_OUT builds somewhere else than dist/ (for checking several changes side by side).
const out = resolve(site, process.env.SV_OUT || "dist");
// The public website (static, not part of the app).
const WEBSITE = ["index.html", "script.js", "styles.css", "favicon.ico", "fonts", "images"];
// Old pages still to move to Vue, and the shared files they use. Each leaves this list when it moves.
const OLD_PAGES = ["insights"];
// Code those old pages share with the Vue pages, written once in app/ and bundled to the address the old
// page loads it from. Leaves this list with the page that uses it.
const LEGACY_BUNDLES = [
  { entry: "app/legacy/insights.ts", out: "insights/studio-parts.js" },
];
// Stylesheets shared the same way: [source, address].
const LEGACY_FILES = [["app/styles/base.css", "insights/base.css"]] as const;

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const f of [...WEBSITE, ...OLD_PAGES.filter((p) => !(p in pages))]) {
  if (existsSync(resolve(site, f))) await cp(resolve(site, f), resolve(out, f), { recursive: true });
}
for (const b of LEGACY_BUNDLES) {
  await build({
    configFile: false, logLevel: "warn", publicDir: false,
    build: {
      outDir: resolve(out, dirname(b.out)), emptyOutDir: false, target: "es2020",
      lib: { entry: resolve(site, b.entry), formats: ["iife"], name: "sv", fileName: () => basename(b.out) },
    },
  });
}
for (const [from, to] of LEGACY_FILES) await copyFile(resolve(site, from), resolve(out, to));
const names = Object.keys(pages);
if (names.length) await build({ configFile: resolve(site, "vite.config.ts"), logLevel: "warn" });
if ("s" in pages) await phoneWorker();
console.log(`Built dist/: ${(await readdir(out)).length} entries; Vue pages: ${names.join(", ") || "none yet"}.`);

// The phone form's service worker (app/s/sw.ts at /s/sw.js): it keeps the page and every hashed file it loads,
// in a cache named after those files, so each release replaces the last one's copy.
async function phoneWorker(): Promise<void> {
  const html = await readFile(resolve(out, "s/index.html"), "utf8");
  // Its scripts, styles and app manifest, all hashed by Vite.
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? ""))];
  const shell = ["/s", ...files, "/fonts/fonts.css", "/images/logo.PNG", "/favicon.ico"];
  const cache = `sv-forms-${createHash("sha256").update(shell.join("\n")).digest("hex").slice(0, 12)}`;
  await build({
    configFile: false, logLevel: "warn", publicDir: false,
    define: { SHELL: JSON.stringify(shell), CACHE: JSON.stringify(cache) },
    build: {
      outDir: resolve(out, "s"), emptyOutDir: false, target: "es2020",
      lib: { entry: resolve(appRoot, "s/sw.ts"), formats: ["iife"], name: "svWorker", fileName: () => "sw.js" },
    },
  });
}
