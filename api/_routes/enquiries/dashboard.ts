// GET /api/enquiries/dashboard?tz=<minutes> - the enquiries dashboard's figures ("enquiries" scope): by stage,
// kind, source and month, how many were won, and how long the first reply took. tz is the browser's
// getTimezoneOffset(), so months and "overdue" follow the team's own calendar. Also how many messages the
// contact form turned away as likely spam in the last 30 days, by reason (contact_refusals).
import { all, db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json } from "../../_lib/http.js";
import { sourceLabel, typeLabels, type EnquiryRow } from "../../_lib/enquiries.js";
import { OPEN_STAGES, SPAM_REASONS, STAGES } from "../../../shared/enquiries.js";
import type { EnquiriesDashboard, Tally } from "../../../shared/api/enquiries.js";

/** Counts per key, biggest first (ties by label). */
function tally(rows: { key: string; label: string }[]): Tally[] {
  const m = new Map<string, Tally>();
  for (const r of rows) { const t = m.get(r.key) ?? { key: r.key, label: r.label, value: 0 }; t.value++; m.set(r.key, t); }
  return [...m.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "enquiries" });
  const tz = Math.max(-840, Math.min(840, Number(new URL(request.url).searchParams.get("tz")) || 0));
  const local = (iso: string): Date => new Date(Date.parse(iso) - tz * 60_000);
  const rows = await all<Pick<EnquiryRow, "created_at" | "type_id" | "type_label" | "stage" | "utm_source" | "referrer" | "first_reply_at" | "follow_up_on">>(c,
    "SELECT created_at, type_id, type_label, stage, utm_source, referrer, first_reply_at, follow_up_on FROM enquiries");
  const labels = await typeLabels(c);
  const today = local(new Date().toISOString()).toISOString().slice(0, 10);

  const won = rows.filter((r) => r.stage === "won").length, notAFit = rows.filter((r) => r.stage === "not_a_fit").length;
  const replied = rows.filter((r) => r.first_reply_at);
  const hours = replied.map((r) => (Date.parse(r.first_reply_at ?? "") - Date.parse(r.created_at)) / 3600e3).filter((h) => Number.isFinite(h) && h >= 0);

  const now = local(new Date().toISOString());
  const months: string[] = [];
  for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const perMonth = new Map(months.map((m) => [m, 0]));
  for (const r of rows) { const m = local(r.created_at).toISOString().slice(0, 7); if (perMonth.has(m)) perMonth.set(m, (perMonth.get(m) ?? 0) + 1); }
  const SPAM_DAYS = 30;
  const refused = await all<{ reason: string; n: number }>(c, "SELECT reason, SUM(n) AS n FROM contact_refusals WHERE day >= ? GROUP BY reason",
    [new Date(Date.now() - (SPAM_DAYS - 1) * 864e5).toISOString().slice(0, 10)]);
  const byReason = SPAM_REASONS.map((s) => ({ key: s.id, label: s.label, value: Number(refused.find((x) => x.reason === s.id)?.n ?? 0) }));
  const monthName = (m: string): string => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

  return json({
    total: rows.length,
    open: rows.filter((r) => OPEN_STAGES.includes(r.stage)).length,
    won, notAFit,
    conversion: won + notAFit ? won / (won + notAFit) : null,
    avgReplyHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
    replied: hours.length,
    overdue: rows.filter((r) => OPEN_STAGES.includes(r.stage) && r.follow_up_on && r.follow_up_on < today).length,
    byStage: STAGES.map((s) => ({ key: s.id, label: s.label, value: rows.filter((r) => r.stage === s.id).length })),
    byType: tally(rows.map((r) => ({ key: r.type_id || "-", label: r.type_id ? labels.get(r.type_id) ?? r.type_label : "Not given" }))),
    bySource: tally(rows.map((r) => { const l = sourceLabel(r); return { key: l.toLowerCase(), label: l }; })),
    byMonth: months.map((m) => ({ key: m, label: monthName(m), value: perMonth.get(m) ?? 0 })),
    spam: { days: SPAM_DAYS, total: byReason.reduce((a, b) => a + b.value, 0), byReason },
  } satisfies EnquiriesDashboard);
}
