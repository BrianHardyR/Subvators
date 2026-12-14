// Enquiries from the website's contact form, as Studio reads them (Team › Enquiries). The routes are in
// api/_routes/enquiries/; the rules for a message are in shared/enquiries.ts.
import type { Client } from "@libsql/client";
import { all, one } from "./db.js";
import { getWebSettings } from "./website.js";
import { effectiveScopes } from "../../shared/scopes.js";
import { STAGES, type Stage } from "../../shared/enquiries.js";
import type { Enquiry, EnquiryNote, EnquiryOwner, EnquiryReply, EnquirySummary } from "../../shared/api/enquiries.js";

export type EnquiryRow = {
  id: string; created_at: string; name: string; organisation: string; email: string; phone: string; type_id: string; type_label: string;
  message: string; consent_at: string; source: string; via: string; referrer: string; utm_source: string; utm_medium: string; utm_campaign: string;
  stage: Stage; stage_at: string; owner_email: string | null; follow_up_on: string | null; first_reply_at: string | null; read_at: string | null; updated_at: string;
};

/** The label a kind has now in the form's settings (renamed kinds show their new words), else the one it was sent with. */
export async function typeLabels(c: Client): Promise<Map<string, string>> {
  return new Map((await getWebSettings(c)).settings.contactForm.types.map((t) => [t.id, t.label]));
}

export const summaryOf = (r: EnquiryRow, labels: Map<string, string>): EnquirySummary => ({
  id: r.id, created: r.created_at, name: r.name, organisation: r.organisation, typeId: r.type_id, typeLabel: labels.get(r.type_id) ?? r.type_label,
  stage: r.stage, owner: r.owner_email, followUp: r.follow_up_on, unread: !r.read_at,
});

/** Active members who can see enquiries, and so can be given one. */
export async function owners(c: Client): Promise<EnquiryOwner[]> {
  const rows = await all<{ email: string; name: string; role: string; scopes: string | null }>(c,
    "SELECT email, name, role, scopes FROM team_users WHERE disabled = 0 AND email <> 'breakglass' ORDER BY name COLLATE NOCASE");
  return rows.filter((r) => effectiveScopes(r.role, r.scopes).includes("enquiries")).map((r) => ({ email: r.email, name: r.name }));
}

/** Everything the enquiry page shows; undefined when there is no such enquiry. */
export async function enquiryReply(c: Client, id: string): Promise<EnquiryReply | undefined> {
  const r = await one<EnquiryRow>(c, "SELECT * FROM enquiries WHERE id = ?", [id]);
  if (!r) return undefined;
  const labels = await typeLabels(c);
  const names = new Map((await all<{ email: string; name: string }>(c, "SELECT email, name FROM team_users")).map((u) => [u.email, u.name]));
  const notes = (await all<{ id: number; kind: "note" | "event"; author_email: string | null; text: string; created_at: string }>(c,
    "SELECT id, kind, author_email, text, created_at FROM enquiry_notes WHERE enquiry_id = ? ORDER BY id", [id]))
    .map((n): EnquiryNote => ({ id: Number(n.id), kind: n.kind, author: n.author_email, authorName: n.author_email ? names.get(n.author_email) ?? n.author_email : null, text: n.text, at: n.created_at }));
  const enquiry: Enquiry = {
    ...summaryOf(r, labels),
    email: r.email, phone: r.phone, message: r.message, consentAt: r.consent_at,
    source: { page: r.source, via: r.via, referrer: r.referrer, utmSource: r.utm_source, utmMedium: r.utm_medium, utmCampaign: r.utm_campaign },
    firstReplyAt: r.first_reply_at, updated: r.updated_at, readAt: r.read_at,
    ownerName: r.owner_email ? names.get(r.owner_email) ?? r.owner_email : null,
  };
  return { enquiry, notes, owners: await owners(c), stages: STAGES.map((s) => ({ id: s.id, label: s.label })) };
}

/** Where an enquiry came from, in a few words, for the dashboard: the campaign, else the site before, else the button. */
export const sourceLabel = (r: Pick<EnquiryRow, "utm_source" | "referrer">): string =>
  r.utm_source ? r.utm_source : r.referrer ? r.referrer.replace(/^www\./, "") : "Direct or unknown";

/**
 * Deletes "Not a fit" enquiries (with their notes) marked that way more than `months` ago. Called from the
 * daily retention run (api/_lib/privacy.ts applyRetention). Returns how many went.
 */
export async function deleteOldNotAFit(c: Client, months: number | null, now = new Date()): Promise<number> {
  if (!months) return 0;
  const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - months);
  const before = d.toISOString();
  const res = await c.batch([
    { sql: "DELETE FROM enquiry_notes WHERE enquiry_id IN (SELECT id FROM enquiries WHERE stage = 'not_a_fit' AND stage_at < ?)", args: [before] },
    { sql: "DELETE FROM enquiries WHERE stage = 'not_a_fit' AND stage_at < ?", args: [before] },
  ], "write");
  return Number(res[1]?.rowsAffected ?? 0);
}
