// The phone form's rules for one interview (shared/phone.ts): what shows, when Next is allowed, what is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Question } from "../shared/form.js";
import { answered, answersToSend, consented, ends, inRange, isShown, outgoing, type Interview } from "../shared/phone.js";

const q = (id: string, extra: Partial<Question> = {}): Question => ({ id, type: "one", text: { en: id }, ...extra });

test("a question with a condition shows only after a matching answer", () => {
  const follow = q("why", { showIf: { listen: ["yes", "sometimes"] } });
  assert.equal(isShown(follow, {}), false);
  assert.equal(isShown(follow, { listen: "no" }), false);
  assert.equal(isShown(follow, { listen: "sometimes" }), true);
  assert.equal(isShown(q("which", { showIf: { stations: "radio" } }), { stations: ["tv", "radio"] }), true, "several answers: any one matches");
});

test("Other needs its words, numbers stay in range, and an end answer ends the form", () => {
  const other = q("src", { type: "many", other: true });
  assert.equal(answered(other, { src: ["other"] }), false);
  assert.equal(answered(other, { src: ["other"], src_other: "church" }), true);
  assert.equal(answered(q("t", { type: "text" }), { t: "" }), false);
  const age = q("age", { type: "number", min: 15, max: 99 });
  assert.equal(inRange(age, { age: 12 }), false);
  assert.equal(inRange(age, { age: 30 }), true);
  assert.equal(inRange(age, {}), true, "an empty box is the required check's job");
  assert.equal(ends(q("consent", { type: "consent", endIf: ["no"] }), { consent: "no" }), true);
});

test("only answers to questions still shown are sent, with Other's words", () => {
  const qs = [q("listen"), q("why", { showIf: { listen: "yes" } }), q("src", { type: "many", other: true })];
  assert.deepEqual(answersToSend(qs, { listen: "no", why: "music", src: ["other"], src_other: "church" }), { listen: "no", src: ["other"], src_other: "church" });
});

test("a finished interview keeps the old app's shape, so interviews already waiting on phones still send", () => {
  const st: Interview = { uid: "u1", version: 3, lang: "sw", started: "2026-12-01T10:00:00.000Z", answers: {}, at: 2, by: "respondent", link: "abcd12", lat: 3.1, lng: 31.2 };
  const item = outgoing(st, "ref-x", false, true, { listen: "yes" }, new Date("2026-12-01T10:05:00.000Z"));
  assert.deepEqual(item, {
    uid: "u1", form: "ref-x", test: false, savedAt: "2026-12-01T10:05:00.000Z",
    payload: { uid: "u1", version: 3, lang: "sw", started: "2026-12-01T10:00:00.000Z", finished: "2026-12-01T10:05:00.000Z", complete: true, answers: { listen: "yes" }, link: "abcd12", by: "respondent", lat: 3.1, lng: 31.2 },
  });
});

test("the phone asks for its location only once the person has agreed, and a refusal never sends one", () => {
  const qs = [q("consent", { type: "consent", endIf: ["no"] }), q("listen")];
  assert.equal(consented(qs, {}), false, "not yet answered");
  assert.equal(consented(qs, { consent: "no" }), false);
  assert.equal(consented(qs, { consent: "yes" }), true);
  assert.equal(consented([q("listen")], {}), true, "a form without a consent question");
  // The one place the phone asks for its location is locate(), which runs after "Yes" (or at the start of a
  // form with no consent question), and whatever is sent goes through placed(), which drops it for a refusal.
  const src = readFileSync("app/s/phone.ts", "utf8");
  assert.equal(src.match(/getCurrentPosition/g)?.length, 1);
  assert.match(src, /function locate\(\): void \{[^]*?getCurrentPosition/);
  assert.equal(src.match(/outgoing\(placed\(/g)?.length, src.match(/outgoing\(/g)?.length, "every interview sent drops a refusal's location");
});
