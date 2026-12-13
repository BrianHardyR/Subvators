// Local stand-in for Vercel: serves the static site and runs /api/* functions. Usage: npm run dev
// (tsx scripts/dev-server.ts).
// Uses the local .data/dev.db unless TURSO_DATABASE_URL is set.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { GET as apiGet, POST as apiPost } from "../api/router.js";
import { GET as searchGet } from "../api/search.js";
if (process.env.FAKE_AI === "1") { process.env.ANTHROPIC_API_KEY ||= "fake"; await import("./fake-ai.js"); }

const root = process.cwd();
// The same response headers as vercel.json (security policy included), so local runs show what Vercel does.
type HeaderRule = { source: string; headers: { key: string; value: string }[] };
const vercel = JSON.parse(await readFile(join(root, "vercel.json"), "utf8")) as { headers?: HeaderRule[] };
const headerRules = (vercel.headers || []).map((h) => ({ re: new RegExp("^" + h.source.replace(/\(\.\*\)/g, ".*") + "$"), headers: h.headers }));
const headersFor = (path: string): Record<string, string> => Object.fromEntries(headerRules.filter((r) => r.re.test(path)).flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));
const port = Number(process.env.PORT || 3000);
if (!process.env.TURSO_DATABASE_URL) mkdirSync(".data", { recursive: true });
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".PNG": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

createServer(async (req, res): Promise<void> => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (url.pathname.startsWith("/api/")) {
      // Same single function Vercel runs (see api/router.ts).
      // Search is its own function on Vercel too (api/search.ts).
      const handler = url.pathname === "/api/search" ? (req.method === "GET" ? searchGet : null)
        : req.method === "GET" ? apiGet : req.method === "POST" ? apiPost : null;
      if (!handler) { res.writeHead(405); res.end(); return; }
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const method = req.method ?? "GET";
      const request = new Request(url, { method, headers, body: ["GET", "HEAD"].includes(method) ? undefined : Buffer.concat(chunks) });
      const response = await handler(request);
      res.writeHead(response.status, { ...headersFor(url.pathname), ...Object.fromEntries(response.headers) });
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (existsSync(file) && (await stat(file)).isDirectory()) file = join(file, "index.html");
    else if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
    // Same as the vercel.json rewrite: /s/<form-id> serves the phone form when no file matches.
    if (!existsSync(file) && /^\/s\/[^/]+$/.test(url.pathname)) file = join(root, "s", "index.html");
    if (!existsSync(file) && /^\/insights\/[^/]+$/.test(url.pathname)) file = join(root, "insights", "index.html");
    if (!existsSync(file)) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { ...headersFor(url.pathname), "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(await readFile(file));
  } catch (err) {
    console.error(err);
    res.writeHead(500); res.end("Server error");
  }
}).listen(port, () => console.log(`Subvators running at http://localhost:${port}`));
