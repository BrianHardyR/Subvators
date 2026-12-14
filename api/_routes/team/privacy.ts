// GET  /api/team/privacy               - the privacy notice settings (admins: the "team" scope)
// GET  /api/team/privacy?months=N      - also how many answers a retention of N months would delete now
// POST /api/team/privacy {privacy, confirmDelete}
//   - admins: save the settings. If the retention period would delete answers straight away,
//     confirmDelete must equal that number (the Studio dialog sends it after asking), so nothing is
//     deleted by surprise. Deletion then runs immediately and daily after that.
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, readJson, logEvent } from "../../_lib/http.js";
import { cleanPrivacy, getPrivacy, countExpired, applyRetention, RETENTION_CHOICES } from "../../_lib/privacy.js";
import type { LastRetentionRun, PrivacyNeedsConfirm, PrivacyReply, PrivacySaved } from "../../../shared/api/team.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "team" });
  const months = Number(new URL(request.url).searchParams.get("months")) || 0;
  const last = await one<{ value: string | null }>(c, "SELECT value FROM app_settings WHERE key = 'retention-run'");
  const out: PrivacyReply = { privacy: await getPrivacy(c), choices: RETENTION_CHOICES, lastRun: last && last.value ? (JSON.parse(last.value) as LastRetentionRun) : null };
  if (months) out.wouldDelete = await countExpired(c, Math.min(120, Math.max(1, Math.round(months))));
  return json(out);
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 10_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "team" });
  const p = cleanPrivacy(body.privacy);
  const would = await countExpired(c, p.retentionMonths);
  if (would && Number(body.confirmDelete) !== would) {
    return json({ error: `Keeping answers for ${p.retentionMonths} months deletes ${would} answer${would === 1 ? "" : "s"} now. Confirm to continue.`, needsConfirm: true, wouldDelete: would } satisfies PrivacyNeedsConfirm, 409);
  }
  await c.execute({ sql: `INSERT INTO app_settings (key, value, updated_by) VALUES ('privacy', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, args: [JSON.stringify(p), user.email] });
  await logEvent(c, "info", "privacy settings saved", { by: user.email, retentionMonths: p.retentionMonths, notice: Boolean(p.controller) });
  const run = p.retentionMonths ? await applyRetention(c, { force: true }) : { deleted: 0 };
  return json({ ok: true, privacy: await getPrivacy(c), deleted: run.deleted || 0 } satisfies PrivacySaved);
}
