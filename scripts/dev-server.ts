// Local stand-in for Vercel: builds the site into dist/ (as Vercel does), serves it with vercel.json's
// headers and rewrites, and runs the /api/* functions. Usage: npm run dev (tsx scripts/dev-server.ts).
// Set NO_BUILD=1 to serve the last build as it is, and SV_OUT to build and serve another folder than dist/.
// Uses the local .data/dev.db unless TURSO_DATABASE_URL is set.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { execFileSync } from "node:child_process";
import { GET as apiGet, POST as apiPost, HEAD as apiHead } from "../api/router.js";
import { GET as searchGet } from "../api/search.js";
if (process.env.FAKE_AI === "1") { process.env.ANTHROPIC_API_KEY ||= "fake"; await import("./fake-ai.js"); }

const site = process.cwd();
if (process.env.NO_BUILD !== "1") execFileSync(process.execPath, ["--import", "tsx", "app/build.ts"], { stdio: "inherit" });
const root = join(site, process.env.SV_OUT || "dist");
// The same response headers as vercel.json (security policy included), so local runs show what Vercel does.
type HeaderRule = { source: string; headers: { key: string; value: string }[] };
type Rewrite = { source: string; destination: string };
const vercel = JSON.parse(await readFile(join(site, "vercel.json"), "utf8")) as { headers?: HeaderRule[]; rewrites?: Rewrite[] };
// vercel.json rewrites for pages (the /api ones are handled above): ":name" is one path part, ":name*" the rest.
const rewrites = (vercel.rewrites || []).filter((r) => !r.source.startsWith("/api")).map((r) => ({
  re: new RegExp("^" + r.source.replace(/:\w+\*/g, ".*").replace(/:\w+/g, "[^/]+") + "$"), to: r.destination,
}));
const headerRules = (vercel.headers || []).map((h) => ({ re: new RegExp("^" + h.source.replace(/\(\.\*\)/g, ".*") + "$"), headers: h.headers }));
const headersFor = (path: string): Record<string, string> => Object.fromEntries(headerRules.filter((r) => r.re.test(path)).flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));
const port = Number(process.env.PORT || 3000);
/** Whether a path is served as a file (or a folder's index.html), as Vercel checks before rewriting. */
async function isFile(path: string): Promise<boolean> {
  const file = normalize(join(root, decodeURIComponent(path)));
  if (!file.startsWith(root)) return false;
  if (existsSync(file)) return !(await stat(file)).isDirectory() || existsSync(join(file, "index.html"));
  return existsSync(file + ".html");
}
if (!process.env.TURSO_DATABASE_URL) mkdirSync(join(site, ".data"), { recursive: true });
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".PNG": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

createServer(async (req, res): Promise<void> => {
  try {
    const asked = new URL(req.url ?? "/", `http://localhost:${port}`);
    // Like Vercel, files come first; then the rewrites. A rewrite to /api/... (the homepage) runs the function,
    // with the headers of the address asked for.
    const toApi = !asked.pathname.startsWith("/api/") && !(await isFile(asked.pathname)) ? rewrites.find((r) => r.re.test(asked.pathname) && r.to.startsWith("/api/"))?.to : undefined;
    const url = toApi ? new URL(toApi, asked) : asked;
    // Like Vercel, a rewrite keeps the query the page was asked with ("/?sent=1" reaches the homepage function).
    if (toApi) for (const [k, v] of asked.searchParams) if (!url.searchParams.has(k)) url.searchParams.append(k, v);
    if (url.pathname.startsWith("/api/")) {
      // Same single function Vercel runs (see api/router.ts).
      // Search is its own function on Vercel too (api/search.ts).
      const handler = url.pathname === "/api/search" ? (req.method === "GET" ? searchGet : null)
        : req.method === "GET" ? apiGet : req.method === "POST" ? apiPost : req.method === "HEAD" ? apiHead : null;
      if (!handler) { res.writeHead(405); res.end(); return; }
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const method = req.method ?? "GET";
      const request = new Request(url, { method, headers, body: ["GET", "HEAD"].includes(method) ? undefined : Buffer.concat(chunks) });
      const response = await handler(request);
      res.writeHead(response.status, { ...headersFor(asked.pathname), ...Object.fromEntries(response.headers) });
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (existsSync(file) && (await stat(file)).isDirectory()) file = join(file, "index.html");
    else if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
    // Like Vercel, files come first; then the rewrites (e.g. /s/<form-id> serves the phone form).
    if (!existsSync(file)) {
      const to = rewrites.find((r) => r.re.test(url.pathname) && !r.to.startsWith("/api/"))?.to;
      if (to) file = join(root, to, existsSync(join(root, to)) && (await stat(join(root, to))).isDirectory() ? "index.html" : "");
      if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
    }
    if (!existsSync(file)) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { ...headersFor(url.pathname), "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(await readFile(file));
  } catch (err) {
    console.error(err);
    res.writeHead(500); res.end("Server error");
  }
}).listen(port, () => console.log(`Subvators running at http://localhost:${port}`));
