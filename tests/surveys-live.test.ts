// Live updates: every write bumps a counter for its area, and /api/changes reports them, so open pages
// refetch only what changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post as rawPost, get as rawGet, reply, signInAdmin, sampleForm } from "./helpers.js";
import { db } from "../api/_lib/db.js";
import type { Changes } from "../shared/api/changes.js";

const BREAKGLASS = "vercel-breakglass-value-0015";
useTestDatabase("live", { BREAKGLASS_PASSWORD: BREAKGLASS });

const sample = sampleForm();
let admin = "";
const post = (path: string, body: unknown, cookie = admin): Promise<Response> => rawPost(path, body, cookie);
const get = (path: string, cookie = admin): Promise<Response> => rawGet(path, cookie);
const changes = async (): Promise<Record<string, number>> => (await reply<Changes>(await get("changes"))).changes;
const n = (v: number | undefined): number => v ?? 0;

test("setup", async () => {
  admin = await signInAdmin(BREAKGLASS);
  assert.ok((await post("forms", { definition: { ...sample, id: "live-a", mode: "self" } })).ok);
  assert.equal((await post("forms/publish", { id: "live-a", version: 1 })).status, 200);
});

test("only the team can ask, and it isn't cached", async () => {
  assert.equal((await get("changes", "")).status, 401);
  assert.equal((await get("changes")).headers.get("cache-control"), "private, no-store");
});

test("each kind of write moves its own area's number, and only that one", async () => {
  const before = await changes();
  assert.ok(n(before.forms) >= 2, "saving and publishing the form counted");
  await post("public/submit", { form: "live-a", responses: [{ uid: "live-answer-1", version: 1, answers: { consent: "yes" } }] }, "");
  let now = await changes();
  assert.equal(now["responses:live-a"], n(before["responses:live-a"]) + 1);
  assert.equal(now.forms, before.forms, "answers don't touch the forms area");

  await post("forms/links", { form: "live-a", name: "Radio" });
  const made = await changes();
  await post("public/open", { form: "live-a", link: null }, "");
  const after1 = await changes();
  assert.equal(after1["links:live-a"], n(made["links:live-a"]) + 1, "a main-link open counts under the form's links");
  assert.equal(after1.forms, made.forms, "and leaves every page's form list alone");

  now = after1;
  await post("enumerators", { name: "Amina" });
  assert.equal((await changes()).enumerators, n(now.enumerators) + 1);

  await post("team/privacy", { privacy: { controller: "A", contact: "b" } });
  assert.ok(n((await changes()).settings) >= 1);

  const c = await db();
  const v = n((await changes())["responses:live-a"]);
  await c.execute("DELETE FROM responses WHERE uid = 'live-answer-1'");
  assert.equal((await changes())["responses:live-a"], v + 1, "deletions count too");
});
