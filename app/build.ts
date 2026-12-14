// Builds the site into dist/, which Vercel serves: the public website is copied as it is, and the Vue pages
// in app/ (Studio, the phone form) are built by Vite.
// Runs as part of `npm run vercel-build`; lives in app/ because .vercelignore leaves scripts/ out of deploys.
import { cp, rm, mkdir, readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { appRoot, pages } from "./pages.js";

const site = resolve(appRoot, "..");
// SV_OUT builds somewhere else than dist/ (for checking several changes side by side).
const out = resolve(site, process.env.SV_OUT || "dist");
// The public website (static, not part of the app).
const WEBSITE = ["index.html", "script.js", "styles.css", "favicon.ico", "fonts", "images"];

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const f of WEBSITE) {
  if (existsSync(resolve(site, f))) await cp(resolve(site, f), resolve(out, f), { recursive: true });
}
const names = Object.keys(pages);
await build({ configFile: resolve(site, "vite.config.ts"), logLevel: "warn" });
if ("s" in pages) await phoneWorker();
console.log(`Built dist/: ${(await readdir(out)).length} entries; Vue pages: ${names.join(", ")}.`);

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
