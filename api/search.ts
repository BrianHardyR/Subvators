// GET /api/search?q=<text>&scope=all|forms|answers - meaning-based search for the team: forms and questions
// for anyone with the forms or results scope, written answers only for those with results.
// Its own Vercel function (not part of api/router.ts) because the model runtime is large and needs
// more memory; vercel.json trims the files it ships. See api/_lib/search.ts for how it works.
import { db } from "./_lib/db.js";
import { requireUser } from "./_lib/auth.js";
import { can } from "../shared/scopes.js";
import { json, error, answerErrors } from "./_lib/http.js";
import { syncIndex, searchIndex, type SyncResult } from "./_lib/search.js";
import type { SearchReply, SearchScope } from "../shared/api/search.js";
import { models } from "./_lib/models.js";

// Bring the index up to date at most once a minute per running instance; searches in between use it as is.
const SYNC_EVERY = 60_000;
let lastSync = 0, syncing: Promise<SyncResult> | null = null;
const SCOPES: SearchScope[] = ["all", "forms", "answers"];
const isScope = (s: string | null): s is SearchScope => SCOPES.some((x) => x === s);

// Not behind api/router.ts, so it answers thrown HttpErrors (such as "Please sign in.") itself.
export const GET = answerErrors(async (request) => {
  const c = await db();
  const user = await requireUser(request, c, { scope: ["forms", "results"] });
  const url = new URL(request.url);
  const q = String(url.searchParams.get("q") || "").slice(0, 200).trim();
  const asked = url.searchParams.get("scope");
  let scope: SearchScope = isScope(asked) ? asked : "all";
  // Without results, what people answered is never searched: "all" means forms and questions only.
  if (!can(user, "results")) {
    if (scope === "answers") return json({ results: [] } satisfies SearchReply);
    scope = "forms";
  }
  if (q.length < 2) return json({ results: [] } satisfies SearchReply);
  const m = models();
  m.warm();
  let pending = 0;
  try {
    if (Date.now() - lastSync > SYNC_EVERY) {
      syncing ||= syncIndex(c, m.embed, m.tag).finally(() => { syncing = null; });
      const s = await syncing;
      pending = s.pending;
      lastSync = pending ? 0 : Date.now();
    }
    const results = await searchIndex(c, q, scope, m);
    return json({ results, pending, note: pending ? "Still reading " + pending + " newer texts; results will fill in over the next searches." : null } satisfies SearchReply);
  } catch (err) {
    console.error("search failed", err);
    return error(503, "Search by meaning isn't available right now. Matches by name still work.");
  }
});
