// The privacy notice shown on every form, and how long answers are kept. Set by an admin on Studio's
// Team tab (POST /api/team/privacy) and stored in app_settings under "privacy".
//   controller: who is responsible for the answers (the data controller), e.g. "Subvators Hub"
//   contact:    where respondents ask to see, correct or delete their answers (email, phone or address)
//   retentionMonths: answers older than this are deleted; null keeps them until the team deletes them
//   notice:     optional extra text added to the notice
import { logEvent } from "./http.js";

export const RETENTION_CHOICES = [6, 12, 18, 24, 36, 48, 60, 84, 120];
export const EMPTY = { controller: "", contact: "", retentionMonths: null, notice: "" };

const text = (v, max, what) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  if (s.length > max) throw new Error(`${what}: at most ${max} characters.`);
  return s;
};

export function cleanPrivacy(p) {
  if (!p || typeof p !== "object") throw new Error("Send the privacy settings.");
  const controller = text(p.controller, 120, "Who is responsible");
  const contact = text(p.contact, 200, "Contact for privacy requests");
  const notice = String(p.notice ?? "").trim();
  if (notice.length > 1000) throw new Error("Extra notice: at most 1000 characters.");
  if (controller && !contact) throw new Error("Add a contact so respondents can ask to see or delete their answers.");
  if (contact && !controller) throw new Error("Add who is responsible for the answers.");
  let retentionMonths = p.retentionMonths ?? null;
  if (retentionMonths !== null) {
    retentionMonths = Number(retentionMonths);
    if (!Number.isInteger(retentionMonths) || retentionMonths < 1 || retentionMonths > 120) throw new Error("Keep answers for: a whole number of months from 1 to 120, or until the team deletes them.");
  }
  return { controller, contact, retentionMonths, notice };
}

export async function getPrivacy(c) {
  const row = (await c.execute({ sql: "SELECT value, updated_by, updated_at FROM app_settings WHERE key = 'privacy'" })).rows[0];
  let v = { ...EMPTY };
  if (row && row.value) { try { v = { ...EMPTY, ...JSON.parse(row.value) }; } catch { /* keep empty */ } }
  return { ...v, updatedBy: row ? row.updated_by : null, updatedAt: row ? row.updated_at : null };
}

// What the form app needs: nothing until the notice is set up.
export async function publicPrivacy(c) {
  const p = await getPrivacy(c);
  if (!p.controller) return null;
  return { controller: p.controller, contact: p.contact, retentionMonths: p.retentionMonths, notice: p.notice || "" };
}

const cutoff = (months, now = new Date()) => {
  const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString();
};

// How many answers (real and test) a retention period would delete now.
export async function countExpired(c, months) {
  if (!months) return 0;
  return Number((await c.execute({ sql: "SELECT COUNT(*) AS n FROM responses WHERE received_at < ?", args: [cutoff(months)] })).rows[0].n);
}

// Deletes answers older than the retention period, with what was worked out from them (search entries,
// AI theme groupings). Runs at most once a day, from busy team pages; force runs it now.
export async function applyRetention(c, { force = false, now = new Date() } = {}) {
  try {
    const p = await getPrivacy(c);
    if (!p.retentionMonths) return { deleted: 0, skipped: "no retention period" };
    if (!force) {
      const last = (await c.execute({ sql: "SELECT value FROM app_settings WHERE key = 'retention-run'" })).rows[0];
      const at = last && last.value ? JSON.parse(last.value).at : null;
      if (at && now - new Date(at) < 20 * 3600e3) return { deleted: 0, skipped: "ran today" };
    }
    const before = cutoff(p.retentionMonths, now);
    const forms = (await c.execute({ sql: "SELECT DISTINCT form_id FROM responses WHERE received_at < ?", args: [before] })).rows.map((r) => r.form_id);
    const res = await c.execute({ sql: "DELETE FROM responses WHERE received_at < ?", args: [before] });
    const deleted = Number(res.rowsAffected || 0);
    const stmts = [{ sql: "INSERT INTO app_settings (key, value, updated_by) VALUES ('retention-run', ?, 'retention') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')", args: [JSON.stringify({ at: now.toISOString(), deleted, before })] }];
    if (deleted) {
      // Search entries of answers that no longer exist ("a:<uid>:<question>"), and AI themes of those forms.
      stmts.push({ sql: "DELETE FROM search_index WHERE kind = 'answer' AND substr(id, 3, instr(substr(id, 3), ':') - 1) NOT IN (SELECT uid FROM responses)", args: [] });
      for (const f of forms) stmts.push({ sql: "DELETE FROM ai_cache WHERE form_id = ? AND kind LIKE 'themes%'", args: [f] });
    }
    await c.batch(stmts, "write");
    if (deleted) await logEvent(c, "info", "answers deleted after the retention period", { deleted, months: p.retentionMonths, before, forms });
    return { deleted, before };
  } catch (err) {
    console.error("retention run failed", err);
    return { deleted: 0, error: err.message };
  }
}
