// Studio Home: recent campaigns, surveys in progress, and what needs attention.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, get, reply, signInAdmin, sampleForm } from "./helpers.js";
import type { HomeReply } from "../shared/api/home.js";
import type { FormsList } from "../shared/api/forms.js";

const BREAKGLASS = "vercel-breakglass-value-0006";
useTestDatabase("home", { BREAKGLASS_PASSWORD: BREAKGLASS });

const sample = sampleForm();
let cookie = "";
const home = async (): Promise<HomeReply> => reply<HomeReply>(await get("home?tz=-180", cookie));

test("Home needs a team sign-in", async () => {
  assert.equal((await get("home")).status, 401);
});

test("a saved draft is a recent campaign that needs publishing", async () => {
  cookie = await signInAdmin(BREAKGLASS);
  await post("forms", { definition: sample }, cookie);
  const h = await home();
  assert.equal(h.recent[0]?.id, sample.id);
  assert.equal(h.inProgress.length, 0);
  assert.ok(h.attention.some((a) => a.kind === "publish" && a.form === sample.id));
});

test("a live form is in progress, with today's count and a nudge when it has no answers", async () => {
  assert.equal((await post("forms/publish", { id: sample.id, version: 1 }, cookie)).status, 200);
  let h = await home();
  assert.equal(h.inProgress.length, 1);
  assert.deepEqual(h.inProgress[0]?.week, [0, 0, 0, 0, 0, 0, 0]);
  assert.ok(h.attention.some((a) => a.kind === "empty"));
  assert.ok(!h.attention.some((a) => a.kind === "publish"));

  // Made-up test answers never count as real progress.
  await post("forms/sample-answers", { id: sample.id, count: 20 }, cookie);
  h = await home();
  assert.equal(h.inProgress[0]?.responses, 0);

  // A target shows on the card; reaching it is flagged.
  assert.equal((await post("insights/targets", { form: sample.id, targets: { total: 1 } }, cookie)).status, 200);
  h = await home();
  assert.equal(h.inProgress[0]?.target, 1);
});

test("forms list carries an updated time for ordering recents", async () => {
  const f = await reply<FormsList>(await get("forms", cookie));
  const updated = f.forms[0]?.updated;
  assert.ok(updated && !Number.isNaN(Date.parse(updated)));
});
