// Local stand-in for Vercel: serves the static site and runs /api/* functions. Usage: npm run dev
// Uses the local .data/dev.db unless TURSO_DATABASE_URL is set.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const port = Number(process.env.PORT || 3000);
if (!process.env.TURSO_DATABASE_URL) mkdirSync(".data", { recursive: true });
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".PNG": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

async function apiModule(pathname) {
  const rel = pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  for (const candidate of [rel + ".js", rel + "/index.js"]) {
    const file = join(root, "api", candidate);
    if (!rel.split("/").some((p) => p.startsWith("_")) && existsSync(file)) return import(pathToFileURL(file).href);
  }
  return null;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (url.pathname.startsWith("/api/")) {
      const mod = await apiModule(url.pathname);
      const handler = mod && mod[req.method];
      if (!handler) { res.writeHead(mod ? 405 : 404); return res.end(); }
      const chunks = []; for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (existsSync(file) && (await stat(file)).isDirectory()) file = join(file, "index.html");
    else if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
    // Same as the vercel.json rewrite: /s/<form-id> serves the phone form when no file matches.
    if (!existsSync(file) && /^\/s\/[^/]+$/.test(url.pathname)) file = join(root, "s", "index.html");
    if (!existsSync(file)) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(await readFile(file));
  } catch (err) {
    console.error(err);
    res.writeHead(500); res.end("Server error");
  }
}).listen(port, () => console.log(`Subvators running at http://localhost:${port}`));
