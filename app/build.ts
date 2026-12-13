// Builds the site into dist/, which Vercel serves. The Vue pages in app/ are built by Vite. Until every
// page has moved to Vue, the remaining old pages are copied as they are (OLD_PAGES shrinks to nothing).
// Runs as part of `npm run vercel-build`; lives in app/ because .vercelignore leaves scripts/ out of deploys.
import { cp, rm, mkdir, readdir, copyFile } from "node:fs/promises";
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
const OLD_PAGES = ["studio", "insights", "s", "vendor"];
// Code those old pages share with the Vue pages, written once in app/ and bundled to the address the old
// page loads it from. Leaves this list with the page that uses it.
const LEGACY_BUNDLES = [
  { entry: "app/legacy/privacy-notice.ts", out: "s/privacy-notice.js" },
  { entry: "app/legacy/share.ts", out: "s/share.js" },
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
console.log(`Built dist/: ${(await readdir(out)).length} entries; Vue pages: ${names.join(", ") || "none yet"}.`);
