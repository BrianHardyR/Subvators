// "How this works" walks through the page in place (app/studio/help/tours.ts); it never navigates away.
// These checks read the source: every tour a page asks for exists, every part a tour points at is marked
// in some page, every guide a tour offers exists, and only Team › Help links to the guide pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (f: string): string => readFileSync(new URL(f, root), "utf8");
const vueFiles = (dir: string): string[] => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? vueFiles(`${dir}/${d.name}`) : d.name.endsWith(".vue") ? [`${dir}/${d.name}`] : []);
const pages = vueFiles("app/studio").map((f) => ({ f, src: read(f) }));
const tours = read("app/studio/help/tours.ts");
const names = new Set([...tours.matchAll(/^ {2}(?:"([\w-]+)"|([\w]+)): \{$/gm)].map((m) => m[1] ?? m[2]));

test("every tour a page asks for is defined", () => {
  assert.ok(names.size > 20, `found only ${names.size} tours`);
  const missing = pages.flatMap(({ f, src }) => [...src.matchAll(/\stour="([\w-]+)"/g)].map((m) => m[1] ?? "").filter((n) => !names.has(n)).map((n) => `${f}: ${n}`));
  assert.deepEqual(missing, []);
});

test("every part a tour points at is marked in a page", () => {
  const marks = new Set(pages.flatMap(({ src }) => [...src.matchAll(/data-tour="([\w-]+)"/g)].map((m) => m[1])));
  const missing = [...tours.matchAll(/at\("([\w-]+)"\)/g)].map((m) => m[1] ?? "").filter((m) => !marks.has(m));
  assert.deepEqual(missing, []);
});

test("every guide a tour offers exists", () => {
  const missing = [...tours.matchAll(/guide: "([\w-]+)"/g)].map((m) => m[1] ?? "").filter((g) => !existsSync(new URL(`app/studio/help/${g}.guide.ts`, root)));
  assert.deepEqual(missing, []);
});

test("\"How this works\" starts the page's tour instead of opening another page", () => {
  // Only Help lists the guides as pages; everywhere else the guide is offered at the end of the tour.
  const links = pages.filter(({ f, src }) => !f.endsWith("/Help.vue") && /name:\s*['"]guide['"]/.test(src)).map(({ f }) => f);
  assert.deepEqual(links, []);
  // A link or button whose words are "How this works" is a HowLink (which starts the tour), never a hand-made one.
  const how = pages.filter(({ src }) => />\s*How (this|who answers) works\s*</.test(src)).map(({ f }) => f);
  assert.deepEqual(how, []);
});

test("every list row has an icon", () => {
  const bare = pages.flatMap(({ f, src }) => [...src.matchAll(/<ListRow\b([\s\S]*?)\/>/g)].filter((m) => !/\bicon=|:icon=/.test(m[1] ?? "")).map(() => f));
  assert.deepEqual(bare, []);
});
