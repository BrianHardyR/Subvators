// Pages Vite builds: the public website (app/index.html, served at /) and every folder in app/ with an
// index.html (app/studio/index.html is served at /studio).
import { readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const appRoot: string = dirname(fileURLToPath(import.meta.url));
export const pages: Record<string, string> = Object.fromEntries(readdirSync(appRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(appRoot, d.name, "index.html")))
  .map((d) => [d.name, resolve(appRoot, d.name, "index.html")]));
pages.index = resolve(appRoot, "index.html");
