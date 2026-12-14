// Insights helpers: chart labels cut at a word boundary, days in the viewer's own time zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitWords } from "../app/studio/insights/labels.js";
import { dayLabel, daysBetween, localDay } from "../app/studio/insights/dates.js";

test("fitWords keeps short labels and cuts long ones at a word", () => {
  assert.equal(fitWords("Female", 12), "Female");
  assert.equal(fitWords("Access to clean drinking water", 16), "Access to clean…");
  assert.ok(fitWords("Supercalifragilistic", 8).length <= 8);
});

test("days use local dates, not UTC", () => {
  const late = new Date(2026, 2, 3, 23, 30); // 11:30pm local on 3 March
  assert.equal(localDay(late.toISOString()), "2026-03-03");
  assert.equal(localDay(""), "");
  assert.deepEqual(daysBetween("2026-02-27", "2026-03-02"), ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.match(dayLabel("2026-03-03"), /3/);
});
