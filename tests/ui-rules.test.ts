// Layout rules that are easy to break and only show on phones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// Every stylesheet, and the <style> blocks of the Vue components.
const vueFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? vueFiles(`${dir}/${d.name}`) : d.name.endsWith(".vue") ? [`${dir}/${d.name}`] : []);
const files = ["app/styles/base.css", "app/studio/studio.css", "app/studio/insights/insights.css", "app/s/app.css", ...vueFiles("app")];
const cssOf = (f: string): string => {
  const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
  return f.endsWith(".vue") ? [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? "").join("\n") : src;
};
const rules = (css: string): { sel: string; body: string }[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: (m[1] ?? "").trim(), body: m[2] ?? "" }));

test("text boxes and menus use at least 16px text, so iPhones don't zoom in (and stay zoomed) on tap", () => {
  const bad: string[] = [];
  for (const f of files) for (const r of rules(cssOf(f))) {
    if (!/(^|[\s,>+~(])(select|input|textarea)\b/.test(r.sel) || /type=(checkbox|radio|file)/.test(r.sel)) continue;
    const m = /font-size:\s*([\d.]+)px/.exec(r.body) || /font:[^;]*?\s([\d.]+)px/.exec(r.body);
    if (m && Number(m[1]) < 16) bad.push(`${f}: ${r.sel} (${m[1]}px)`);
  }
  assert.deepEqual(bad, []);
});

test("grid columns never demand more than the screen is wide", () => {
  const bad: string[] = [];
  for (const f of files) {
    const css = cssOf(f);
    for (const m of css.matchAll(/minmax\((\d+)px/g)) if (Number(m[1]) > 280) bad.push(`${f}: minmax(${m[1]}px …) - use minmax(min(100%, ${m[1]}px), …)`);
  }
  assert.deepEqual(bad, []);
});
