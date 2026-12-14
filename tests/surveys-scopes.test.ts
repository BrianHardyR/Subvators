// What each team member can do (their scopes, shared/scopes.ts): the defaults, admins having everything,
// what an admin may set, and every kind of route refusing someone without its scope.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useTestDatabase, post, get, getRequest, reply, errorOf, cookieOf, signInAdmin, sampleForm } from "./helpers.js";
import { db, one } from "../api/_lib/db.js";
import { GET as search } from "../api/search.js";
import { SCOPES, DEFAULT_SCOPES, cleanScopes, effectiveScopes, scopeSummary, type Scope } from "../shared/scopes.js";
import type { SignedIn } from "../shared/api/auth.js";
import type { HomeReply } from "../shared/api/home.js";
import type { MemberAdded, MembersReply, MemberUpdated } from "../shared/api/team-members.js";

const BREAKGLASS = "vercel-breakglass-value-0016";
useTestDatabase("scopes", { BREAKGLASS_PASSWORD: BREAKGLASS, SEARCH_FAKE: "1" });

const sample = sampleForm();
const EMAIL = "fieldlead@example.org";
let admin = "", member = "";
const me = async (cookie: string): Promise<SignedIn> => reply<SignedIn>(await get("auth/me", cookie));
const setScopes = (scopes: unknown, email = EMAIL): Promise<Response> => post("team/update", { email, action: "scopes", scopes }, admin);
async function give(scopes: Scope[]): Promise<void> {
  const r = await setScopes(scopes);
  assert.equal(r.status, 200, await r.clone().text());
}

test("setup: an admin, a member and a live form", async () => {
  admin = await signInAdmin(BREAKGLASS);
  const { temporaryPassword } = await reply<MemberAdded>(await post("team", { name: "Field Lead", email: EMAIL }, admin));
  const first = await post("auth/login", { email: EMAIL, password: temporaryPassword });
  // The sign-in reply already says what they can do, so Studio shows the right tabs at once.
  assert.deepEqual((await reply<SignedIn>(first)).scopes, [...DEFAULT_SCOPES]);
  member = cookieOf(await post("auth/password", { current: temporaryPassword, next: "green hills of yumbe" }, cookieOf(first)));
  assert.ok(member);
  assert.equal((await post("forms", { definition: sample }, admin)).status, 201);
  assert.equal((await post("forms/publish", { id: sample.id, version: 1, override: true }, admin)).status, 200);
});

test("members start with the defaults (nothing stored), admins have every scope", async () => {
  const row = await one<{ scopes: string | null }>(await db(), "SELECT scopes FROM team_users WHERE email = ?", [EMAIL]);
  assert.equal(row?.scopes, null);
  const m = await me(member);
  assert.deepEqual(m.scopes, ["forms", "results", "enumerators"]);
  assert.equal(m.role, "member");
  assert.deepEqual((await me(admin)).scopes, SCOPES.map((s) => s.id));
  // The members list shows the same, for the admin's summary line.
  const list = await reply<MembersReply>(await get("team", admin));
  assert.deepEqual(list.members.find((x) => x.email === EMAIL)?.scopes, [...DEFAULT_SCOPES]);
  assert.equal(list.members.find((x) => x.email === "breakglass")?.scopes.length, SCOPES.length);
});

test("only known scopes can be given, never team, and never to an admin", async () => {
  assert.equal((await setScopes(["forms", "bogus"])).status, 400);
  assert.match(await errorOf(await setScopes(["bogus"])), /no scope called “bogus”/);
  const team = await setScopes(["forms", "team"]);
  assert.equal(team.status, 400);
  assert.match(await errorOf(team), /admin role/);
  assert.equal((await setScopes("forms")).status, 400, "a list, not a word");
  assert.equal((await setScopes(["forms"], "breakglass")).status, 400, "admins already have everything");
  // Members can't change anyone's scopes, their own included.
  assert.equal((await post("team/update", { email: EMAIL, action: "scopes", scopes: ["website"] }, member)).status, 403);
  // Working on enquiries brings seeing them.
  const r = await setScopes(["enquiries.manage", "forms", "forms"]);
  assert.equal(r.status, 200);
  assert.deepEqual((await reply<MemberUpdated>(r)).scopes, ["forms", "enquiries", "enquiries.manage"]);
  assert.deepEqual((await me(member)).scopes, ["forms", "enquiries", "enquiries.manage"], "takes effect without signing in again");
});

test("each scope opens its routes and nothing else", async () => {
  const form = encodeURIComponent(sample.id);
  // [scope, what to try]: each needs that scope, and each is refused with none.
  const checks: [Scope, () => Promise<Response>][] = [
    ["forms", () => get(`forms/get?id=${form}`, member)],
    ["forms", () => get(`forms/links?form=${form}`, member)],
    ["forms", () => get(`forms/enumerators?form=${form}`, member)],
    ["forms", () => post("forms/close", { id: sample.id, closesAt: null }, member)],
    ["forms", () => get(`public/form?id=${form}&preview=1`, member)],
    ["results", () => get(`insights/data?form=${form}`, member)],
    ["results", () => post("insights/targets", { form: sample.id, targets: null }, member)],
    ["enumerators", () => get("enumerators", member)],
    ["website", () => get("website/settings", member)],
  ];
  await give([]);
  for (const [scope, run] of checks) {
    const r = await run();
    assert.equal(r.status, 403, `without ${scope}: ${r.url}`);
  }
  assert.match(await errorOf(await get("enumerators", member)), /don't have access to Enumerators/);
  for (const [scope, run] of checks) {
    await give([scope]);
    const r = await run();
    assert.equal(r.status, 200, `with ${scope}: ${await r.clone().text()}`);
    // ...and the other scopes don't open it.
    await give(SCOPES.map((s) => s.id).filter((s): s is Scope => s !== scope && s !== "team"));
    assert.equal((await run()).status, 403, `only ${scope} opens it`);
  }
});

test("the forms list serves Forms and Insights; search hides answers without results", async () => {
  await give([]);
  assert.equal((await get("forms", member)).status, 403);
  const find = (cookie: string, scope = "all"): Promise<Response> => search(getRequest(`search?q=x&scope=${scope}`, { cookie }));
  assert.equal((await find(member)).status, 403);
  await give(["results"]);
  assert.equal((await get("forms", member)).status, 200);
  assert.equal((await find(member)).status, 200);
  await give(["forms"]);
  assert.equal((await get("forms", member)).status, 200);
  // What people answered is found by an admin, but never by a forms-only member, in any search scope.
  await (await db()).execute({ sql: "INSERT INTO responses (uid, form_id, version, consent, complete, answers, is_test) VALUES ('s-1', ?, 1, 1, 1, ?, 0)", args: [sample.id, JSON.stringify({ consent: "yes", q12: "We need clean water near block 4" })] });
  const kinds = async (cookie: string, scope: string): Promise<string[]> =>
    (await reply<{ results: { kind: string }[] }>(await search(getRequest(`search?q=clean+water+block&scope=${scope}`, { cookie })))).results.map((x) => x.kind);
  assert.ok((await kinds(admin, "answers")).includes("answer"));
  assert.deepEqual(await kinds(member, "answers"), []);
  assert.ok(!(await kinds(member, "all")).includes("answer"));
  await (await db()).execute("DELETE FROM responses WHERE uid = 's-1'");
});

test("making a test answer or a new enumerator code needs the right scope too", async () => {
  await give(["results"]);
  assert.equal((await post("public/submit", { form: sample.id, test: true, responses: [{ uid: "test-answer-1", version: 1, consent: true, answers: {} }] }, member)).status, 403);
  await give(["forms"]);
  const issued = await post("forms/enumerators", { form: sample.id, name: "Amina" }, member);
  assert.equal(issued.status, 403, "a new code is the enumerators scope's");
  await give(["forms", "enumerators"]);
  assert.equal((await post("forms/enumerators", { form: sample.id, name: "Amina" }, member)).status, 201);
});

test("team pages stay admin-only, whatever a member is given", async () => {
  await give(SCOPES.map((s) => s.id).filter((s): s is Scope => s !== "team"));
  for (const path of ["team", "team/backup", "team/privacy"]) {
    assert.equal((await get(path, member)).status, 403, path);
    assert.equal((await get(path, admin)).status, 200, path);
  }
  assert.equal((await post("team", { name: "X", email: "x@example.org" }, member)).status, 403);
  assert.match(await errorOf(await get("team", member)), /Only admins/);
});

test("Home shows nothing from areas a member can't see", async () => {
  const home = async (): Promise<HomeReply> => reply<HomeReply>(await get("home", member));
  await give(["enumerators"]);
  let h = await home();
  assert.deepEqual(h, { recent: [], inProgress: [], attention: [] });
  // Results alone: the live survey and its counts, but no reminders about editing or publishing forms.
  await give(["results"]);
  h = await home();
  assert.deepEqual(h.recent, []);
  assert.equal(h.inProgress[0]?.id, sample.id);
  assert.deepEqual(h.attention, []);
  await give(["forms"]);
  h = await home();
  assert.equal(h.recent[0]?.id, sample.id);
  assert.ok(h.attention.some((a) => a.form === sample.id));
  // The reminder about members who haven't chosen a password is for admins.
  await post("team", { name: "New Person", email: "new@example.org" }, admin);
  assert.ok(!(await home()).attention.some((a) => a.kind === "team"));
  assert.ok((await reply<HomeReply>(await get("home", admin))).attention.some((a) => a.kind === "team"));
  // Live-update counters are only numbers, so everyone signed in gets them.
  assert.equal((await get("changes", member)).status, 200);
});

test("deleting a form with real answers is for admins", async () => {
  await give(["forms"]);
  const c = await db();
  await c.execute({ sql: "INSERT INTO responses (uid, form_id, version, consent, complete, answers, is_test) VALUES ('real-1', ?, 1, 1, 1, '{}', 0)", args: [sample.id] });
  await post("forms/close", { id: sample.id }, admin);
  const r = await post("forms/delete", { id: sample.id, confirm: sample.id }, member);
  assert.equal(r.status, 403);
  assert.match(await errorOf(r), /Only an admin/);
});

test("an admin made a member again gets their stored scopes back; admins have all whatever is stored", async () => {
  await give(["results"]);
  assert.equal((await post("team/update", { email: EMAIL, action: "make-admin" }, admin)).status, 200);
  assert.deepEqual((await me(member)).scopes, SCOPES.map((s) => s.id));
  assert.equal((await get("team", member)).status, 200);
  assert.equal((await post("team/update", { email: EMAIL, action: "make-member" }, admin)).status, 200);
  assert.deepEqual((await me(member)).scopes, ["results"]);
});

test("stored scopes are read carefully, and summarised in plain words", () => {
  assert.deepEqual(effectiveScopes("member", null), [...DEFAULT_SCOPES]);
  assert.deepEqual(effectiveScopes("member", "[]"), []);
  assert.deepEqual(effectiveScopes("member", '["team","forms","nope"]'), ["forms"], "never more than allowed");
  assert.deepEqual(effectiveScopes("member", "not json"), [...DEFAULT_SCOPES]);
  assert.deepEqual(effectiveScopes("admin", "[]"), SCOPES.map((s) => s.id));
  assert.deepEqual(cleanScopes(["website", "forms"]), ["forms", "website"]);
  assert.equal(scopeSummary("admin", []), "Everything");
  assert.equal(scopeSummary("member", ["forms", "results", "enumerators"]), "Forms, Results, Enumerators");
  assert.equal(scopeSummary("member", ["enquiries", "enquiries.manage"]), "Work on enquiries");
  assert.equal(scopeSummary("member", []), "Home only");
});
