// Layout rules that are easy to break and only show on phones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const files = ["studio/studio.css", "insights/insights.css", "s/app.css"];
const rules = (css: string): { sel: string; body: string }[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: (m[1] ?? "").trim(), body: m[2] ?? "" }));

test("text boxes and menus use at least 16px text, so iPhones don't zoom in (and stay zoomed) on tap", () => {
  const bad: string[] = [];
  for (const f of files) for (const r of rules(readFileSync(new URL("../" + f, import.meta.url), "utf8"))) {
    if (!/(^|[\s,>+~(])(select|input|textarea)\b/.test(r.sel) || /type=(checkbox|radio|file)/.test(r.sel)) continue;
    const m = /font-size:\s*([\d.]+)px/.exec(r.body) || /font:[^;]*?\s([\d.]+)px/.exec(r.body);
    if (m && Number(m[1]) < 16) bad.push(`${f}: ${r.sel} (${m[1]}px)`);
  }
  assert.deepEqual(bad, []);
});

test("grid columns never demand more than the screen is wide", () => {
  const bad: string[] = [];
  for (const f of files) {
    const css = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    for (const m of css.matchAll(/minmax\((\d+)px/g)) if (Number(m[1]) > 280) bad.push(`${f}: minmax(${m[1]}px …) - use minmax(min(100%, ${m[1]}px), …)`);
  }
  assert.deepEqual(bad, []);
});
