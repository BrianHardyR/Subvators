// Builds the site into dist/, which Vercel serves: Vite builds the pages in app/ (the public website, Studio,
// the phone form), the website's photos are made into web sizes (shared/photos.ts), and the fonts, icons,
// robots.txt, sitemap and 404 page are copied as they are.
// The homepage and the contact page are not left in dist/: they are moved to build/<out>/home.html and
// contact.html, where the function that serves "/" and "/contact" fills in the web settings
// (api/_lib/website.ts). A dist/index.html (or dist/contact/index.html) would be served as a file, and the
// function would never run.
// Runs as part of `npm run vercel-build`; lives in app/ because .vercelignore leaves scripts/ out of deploys.
import { cp, rm, mkdir, readdir, readFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "vite";
import sharp from "sharp";
import { ICON_WIDTHS, LOGO_WIDTHS, PHOTOS, WIDTHS } from "../shared/photos.js";
import { pageTemplateFile, type SitePage } from "../shared/web-settings.js";
import { appRoot, pages } from "./pages.js";

const site = resolve(appRoot, "..");
// SV_OUT builds somewhere else than dist/ (for checking several changes side by side).
const out = resolve(site, process.env.SV_OUT || "dist");
// Files served as they are, at the same addresses. (images/ is the media library: only web copies are served.)
const WEBSITE = ["favicon.ico", "apple-touch-icon.png", "robots.txt", "sitemap.xml", "404.html", "fonts"];

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const f of WEBSITE) {
  if (existsSync(resolve(site, f))) await cp(resolve(site, f), resolve(out, f), { recursive: true });
}
await webImages();
const names = Object.keys(pages);
await build({ configFile: resolve(site, "vite.config.ts"), logLevel: "warn" });
if ("s" in pages) await phoneWorker();
await movePage("home", "index.html", ["header-button", "hero-buttons", "footer-actions"]);
await movePage("contact", "contact/index.html", ["header-button", "contact-intro", "contact-details", "contact-form", "contact-footer"]);
await rm(resolve(out, "contact"), { recursive: true, force: true });
console.log(`Built dist/: ${(await readdir(out)).length} entries; pages: ${names.join(", ")}.`);

// A built page the function fills in goes to build/<out>/<page>.html (vercel.json ships them with api/router.ts).
async function movePage(page: SitePage, built: string, markers: string[]): Promise<void> {
  const to = resolve(site, pageTemplateFile(out, page));
  await mkdir(dirname(to), { recursive: true });
  await rename(resolve(out, built), to);
  const html = await readFile(to, "utf8");
  for (const name of markers) {
    if (!html.includes(`<!-- web:${name} -->`) || !html.includes(`<!-- /web:${name} -->`)) throw new Error(`The built ${page} page lost its <!-- web:${name} --> markers, so web settings can't be filled in.`);
  }
}

// The phone form's service worker (app/s/sw.ts at /s/sw.js): it keeps the page and every hashed file it loads,
// in a cache named after those files, so each release replaces the last one's copy.
async function phoneWorker(): Promise<void> {
  const html = await readFile(resolve(out, "s/index.html"), "utf8");
  // Its scripts, styles and app manifest, all hashed by Vite.
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? ""))];
  const shell = ["/s", ...files, "/fonts/fonts.css", "/img/logo-96.png", "/favicon.ico"];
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

// The website's photos as WebP at each width (never wider than the original), the logos and app icons as PNG,
// and the 1200x630 link-preview image. All at /img/.
async function webImages(): Promise<void> {
  const dir = resolve(out, "img");
  await mkdir(dir);
  const media = (f: string) => resolve(site, "images", f);
  await Promise.all(Object.entries(PHOTOS).flatMap(([id, file]) => Object.entries(WIDTHS).map(([size, width]) =>
    sharp(media(file)).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78, effort: 5 })
      .toFile(resolve(dir, `${id}-${size}.webp`)))));
  await Promise.all([
    ...LOGO_WIDTHS.map((w) => sharp(media("logo.PNG")).resize(w, w).png({ compressionLevel: 9, palette: true }).toFile(resolve(dir, `logo-${w}.png`))),
    ...ICON_WIDTHS.map((w) => sharp(media("logo-favicon.PNG")).resize(w, w).png({ compressionLevel: 9, palette: true }).toFile(resolve(dir, `icon-${w}.png`))),
  ]);
  // Link previews: the logo on the brand's paper colour beside a partner photo.
  const logo = await sharp(media("logo.PNG")).resize(380, 380).png().toBuffer();
  const picture = await sharp(media(PHOTOS["yaden-dialogue"])).rotate().resize(630, 630, { fit: "cover" }).toBuffer();
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#fbfaf5" } })
    .composite([{ input: logo, left: 95, top: 125 }, { input: picture, left: 570, top: 0 }])
    .jpeg({ quality: 82, mozjpeg: true }).toFile(resolve(dir, "og.jpg"));
}
