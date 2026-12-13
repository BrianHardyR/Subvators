// Builds the site into dist/, which Vercel serves. The Vue pages in app/ are built by Vite. Until every
// page has moved to Vue, the remaining old pages are copied as they are (OLD_PAGES shrinks to nothing).
// Runs as part of `npm run vercel-build`; lives in app/ because .vercelignore leaves scripts/ out of deploys.
import { cp, rm, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { appRoot, pages } from "./pages.js";

const site = resolve(appRoot, "..");
const out = resolve(site, "dist");
// The public website (static, not part of the app).
const WEBSITE = ["index.html", "script.js", "styles.css", "favicon.ico", "fonts", "images"];
// Old pages still to move to Vue, and the shared files they use. Each leaves this list when it moves.
const OLD_PAGES = ["studio", "insights", "s", "vendor"];

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const f of [...WEBSITE, ...OLD_PAGES.filter((p) => !(p in pages))]) {
  if (existsSync(resolve(site, f))) await cp(resolve(site, f), resolve(out, f), { recursive: true });
}
const names = Object.keys(pages);
if (names.length) await build({ configFile: resolve(site, "vite.config.ts"), logLevel: "warn" });
console.log(`Built dist/: ${(await readdir(out)).length} entries; Vue pages: ${names.join(", ") || "none yet"}.`);
