// GET /api/search?q=<text>&scope=all|forms|answers - meaning-based search for the team.
// Its own Vercel function (not part of api/router.js) because the model runtime is large and needs
// more memory; vercel.json trims the files it ships. See api/_lib/search.js for how it works.
import { db } from "./_lib/db.js";
import { requireUser } from "./_lib/auth.js";
import { json, error } from "./_lib/http.js";
import { syncIndex, searchIndex } from "./_lib/search.js";
import { models } from "./_lib/models.js";

// Bring the index up to date at most once a minute per running instance; searches in between use it as is.
const SYNC_EVERY = 60_000;
let lastSync = 0, syncing = null;

export async function GET(request) {
  const c = await db();
  const { fail } = await requireUser(request, c);
  if (fail) return error(...fail);
  const url = new URL(request.url);
  const q = String(url.searchParams.get("q") || "").slice(0, 200).trim();
  const scope = ["all", "forms", "answers"].includes(url.searchParams.get("scope")) ? url.searchParams.get("scope") : "all";
  if (q.length < 2) return json({ results: [] });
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
    return json({ results, pending, note: pending ? "Still reading " + pending + " newer texts; results will fill in over the next searches." : null });
  } catch (err) {
    console.error("search failed", err);
    return error(503, "Search by meaning isn't available right now. Matches by name still work.");
  }
}
