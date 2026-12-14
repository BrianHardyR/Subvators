// GET /api/enquiries/export - every enquiry as a spreadsheet (CSV), newest first ("enquiries.manage").
// Cells that a spreadsheet would run as a formula are written as text (shared/csv.ts).
import { all, db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { logEvent } from "../../_lib/http.js";
import { typeLabels, type EnquiryRow } from "../../_lib/enquiries.js";
import { csvCell } from "../../../shared/csv.js";
import { stageLabel } from "../../../shared/enquiries.js";

const COLUMNS: [string, (r: EnquiryRow, labels: Map<string, string>) => string][] = [
  ["Received", (r) => r.created_at],
  ["Name", (r) => r.name],
  ["Organisation", (r) => r.organisation],
  ["Email", (r) => r.email],
  ["Phone", (r) => r.phone],
  ["Kind", (r, l) => l.get(r.type_id) ?? r.type_label],
  ["Message", (r) => r.message],
  ["Stage", (r) => stageLabel(r.stage)],
  ["Owner", (r) => r.owner_email ?? ""],
  ["Follow up on", (r) => r.follow_up_on ?? ""],
  ["First reply", (r) => r.first_reply_at ?? ""],
  ["Consent given", (r) => r.consent_at],
  ["Page", (r) => r.source],
  ["Button", (r) => r.via],
  ["Came from", (r) => r.referrer],
  ["utm_source", (r) => r.utm_source],
  ["utm_medium", (r) => r.utm_medium],
  ["utm_campaign", (r) => r.utm_campaign],
];

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  const user = await requireUser(request, c, { scope: "enquiries.manage" });
  const rows = await all<EnquiryRow>(c, "SELECT * FROM enquiries ORDER BY created_at DESC, id");
  const labels = await typeLabels(c);
  const lines = [COLUMNS.map(([h]) => csvCell(h)).join(","), ...rows.map((r) => COLUMNS.map(([, get]) => csvCell(get(r, labels))).join(","))];
  await logEvent(c, "info", "enquiries exported", { by: user.email, rows: rows.length });
  const day = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="enquiries-${day}.csv"`, "cache-control": "no-store" },
  });
}
