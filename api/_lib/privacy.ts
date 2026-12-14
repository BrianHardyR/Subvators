// The privacy notice shown on every form, and how long answers are kept. Set by an admin on Studio's
// Team tab (POST /api/team/privacy) and stored in app_settings under "privacy".
//   controller: who is responsible for the answers (the data controller), e.g. "Subvators Hub"
//   contact:    where respondents ask to see, correct or delete their answers (email, phone or address)
//   retentionMonths: answers older than this are deleted; null keeps them until the team deletes them
//   notice:     optional extra text added to the notice
import type { Client, InStatement } from "@libsql/client";
import { HttpError, logEvent, messageOf } from "./http.js";
import { all, one } from "./db.js";
import { getWebSettings } from "./website.js";
import { deleteOldNotAFit } from "./enquiries.js";
import type { PrivacyInfo, PrivacySettings, RetentionRun } from "../../shared/api/team.js";

export const RETENTION_CHOICES = [6, 12, 18, 24, 36, 48, 60, 84, 120];
export const EMPTY: PrivacySettings = { controller: "", contact: "", retentionMonths: null, notice: "" };

const text = (v: unknown, max: number, what: string): string => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  if (s.length > max) throw new HttpError(400, `${what}: at most ${max} characters.`);
  return s;
};

// Throws HttpError(400) with a message for the person when a setting isn't valid.
export function cleanPrivacy(input: unknown): PrivacySettings {
  if (!input || typeof input !== "object") throw new HttpError(400, "Send the privacy settings.");
  const p = input as Partial<Record<keyof PrivacySettings, unknown>>;
  const controller = text(p.controller, 120, "Who is responsible");
  const contact = text(p.contact, 200, "Contact for privacy requests");
  const notice = String(p.notice ?? "").trim();
  if (notice.length > 1000) throw new HttpError(400, "Extra notice: at most 1000 characters.");
  if (controller && !contact) throw new HttpError(400, "Add a contact so respondents can ask to see or delete their answers.");
  if (contact && !controller) throw new HttpError(400, "Add who is responsible for the answers.");
  let retentionMonths: number | null = null;
  if (p.retentionMonths != null) {
    retentionMonths = Number(p.retentionMonths);
    if (!Number.isInteger(retentionMonths) || retentionMonths < 1 || retentionMonths > 120) throw new HttpError(400, "Keep answers for: a whole number of months from 1 to 120, or until the team deletes them.");
  }
  return { controller, contact, retentionMonths, notice };
}

export async function getPrivacy(c: Client): Promise<PrivacyInfo> {
  const row = await one<{ value: string | null; updated_by: string | null; updated_at: string | null }>(c, "SELECT value, updated_by, updated_at FROM app_settings WHERE key = 'privacy'");
  let v: PrivacySettings = { ...EMPTY };
  if (row && row.value) { try { v = { ...EMPTY, ...(JSON.parse(row.value) as Partial<PrivacySettings>) }; } catch { /* keep empty */ } }
  return { ...v, updatedBy: row ? row.updated_by : null, updatedAt: row ? row.updated_at : null };
}

// What the form app needs: nothing until the notice is set up.
export async function publicPrivacy(c: Client): Promise<PrivacySettings | null> {
  const p = await getPrivacy(c);
  if (!p.controller) return null;
  return { controller: p.controller, contact: p.contact, retentionMonths: p.retentionMonths, notice: p.notice || "" };
}

const cutoff = (months: number, now = new Date()): string => {
  const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString();
};

// How many answers (real and test) a retention period would delete now.
export async function countExpired(c: Client, months: number | null): Promise<number> {
  if (!months) return 0;
  return Number((await one<{ n: number }>(c, "SELECT COUNT(*) AS n FROM responses WHERE received_at < ?", [cutoff(months)]))?.n ?? 0);
}

// Deletes answers older than the retention period, with what was worked out from them (search entries,
// AI theme groupings), and enquiries marked "Not a fit" longer ago than the contact form's settings keep
// them (api/_lib/enquiries.ts). Runs at most once a day, from busy team pages; force runs it now.
export async function applyRetention(c: Client, { force = false, now = new Date() } = {}): Promise<RetentionRun> {
  try {
    const p = await getPrivacy(c);
    const keepNotAFit = (await getWebSettings(c)).settings.contactForm.keepNotAFitMonths;
    if (!p.retentionMonths && !keepNotAFit) return { deleted: 0, skipped: "no retention period" };
    if (!force) {
      const last = await one<{ value: string | null }>(c, "SELECT value FROM app_settings WHERE key = 'retention-run'");
      const at = last && last.value ? (JSON.parse(last.value) as { at?: string }).at : null;
      if (at && now.getTime() - new Date(at).getTime() < 20 * 3600e3) return { deleted: 0, skipped: "ran today" };
    }
    const enquiries = await deleteOldNotAFit(c, keepNotAFit, now);
    if (enquiries) await logEvent(c, "info", "'Not a fit' enquiries deleted after the retention period", { deleted: enquiries, months: keepNotAFit });
    let deleted = 0, before: string | undefined;
    const stmts: InStatement[] = [];
    if (p.retentionMonths) {
      before = cutoff(p.retentionMonths, now);
      const cut = before;
      const forms = (await all<{ form_id: string }>(c, "SELECT DISTINCT form_id FROM responses WHERE received_at < ?", [cut])).map((r) => r.form_id);
      const res = await c.execute({ sql: "DELETE FROM responses WHERE received_at < ?", args: [cut] });
      deleted = Number(res.rowsAffected || 0);
      if (deleted) {
        // Search entries of answers that no longer exist ("a:<uid>:<question>"), and AI themes of those forms.
        stmts.push({ sql: "DELETE FROM search_index WHERE kind = 'answer' AND substr(id, 3, instr(substr(id, 3), ':') - 1) NOT IN (SELECT uid FROM responses)", args: [] });
        for (const f of forms) stmts.push({ sql: "DELETE FROM ai_cache WHERE form_id = ? AND kind LIKE 'themes%'", args: [f] });
        await logEvent(c, "info", "answers deleted after the retention period", { deleted, months: p.retentionMonths, before: cut, forms });
      }
    }
    stmts.push({ sql: "INSERT INTO app_settings (key, value, updated_by) VALUES ('retention-run', ?, 'retention') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')", args: [JSON.stringify({ at: now.toISOString(), deleted, before: before ?? null, enquiries })] });
    await c.batch(stmts, "write");
    return { deleted, enquiries, ...(before ? { before } : {}) };
  } catch (err) {
    console.error("retention run failed", err);
    return { deleted: 0, error: messageOf(err) };
  }
}
