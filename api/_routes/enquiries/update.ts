// POST /api/enquiries/update {id, stage?, owner?, followUp?, note?} - work on an enquiry ("enquiries.manage").
//   stage:    one of the stages; moving to Contacted or In conversation sets the first reply time if unset
//   owner:    a member who can see enquiries (their email), or null for nobody
//   followUp: a day ("YYYY-MM-DD") to come back to it, or null
//   note:     a note to add (at most 4000 characters)
// Each change of stage, owner or follow-up is recorded in the enquiry's history (enquiry_notes, kind 'event').
import type { InStatement } from "@libsql/client";
import { db, one } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, readJson, HttpError } from "../../_lib/http.js";
import { enquiryReply, owners, type EnquiryRow } from "../../_lib/enquiries.js";
import { cleanDay, isStage, stageLabel, REPLY_STAGES } from "../../../shared/enquiries.js";
import type { EnquiryUpdated } from "../../../shared/api/enquiries.js";

export const MAX_NOTE = 4000;
const day = (d: string): string => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 20_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "enquiries.manage" });
  const id = String(body.id || "").slice(0, 40);
  const row = await one<EnquiryRow>(c, "SELECT * FROM enquiries WHERE id = ?", [id]);
  if (!row) throw new HttpError(404, "This enquiry isn't there any more. It may have been deleted.");
  const now = new Date().toISOString();
  const sets: string[] = [], args: (string | null)[] = [], events: string[] = [];

  if ("stage" in body) {
    if (!isStage(body.stage)) throw new HttpError(400, "Choose one of the stages.");
    if (body.stage !== row.stage) {
      sets.push("stage = ?", "stage_at = ?"); args.push(body.stage, now);
      if (REPLY_STAGES.includes(body.stage) && !row.first_reply_at) { sets.push("first_reply_at = ?"); args.push(now); }
      events.push(`Moved from ${stageLabel(row.stage)} to ${stageLabel(body.stage)}`);
    }
  }
  if ("owner" in body) {
    const owner = body.owner == null || body.owner === "" ? null : String(body.owner);
    if (owner !== row.owner_email) {
      const who = owner ? (await owners(c)).find((o) => o.email === owner) : null;
      if (owner && !who) throw new HttpError(400, "Choose someone on the team who can see enquiries.");
      sets.push("owner_email = ?"); args.push(owner);
      events.push(who ? `Given to ${who.name}` : "Owner removed");
    }
  }
  if ("followUp" in body) {
    const d = cleanDay(body.followUp);
    if (d === undefined) throw new HttpError(400, "Choose a day to follow up, or clear it.");
    if (d !== row.follow_up_on) {
      sets.push("follow_up_on = ?"); args.push(d);
      events.push(d ? `Follow up on ${day(d)}` : "Follow-up cleared");
    }
  }
  const note = typeof body.note === "string" ? body.note.replace(/\r\n?/g, "\n").trim() : "";
  if ("note" in body && !note) throw new HttpError(400, "Write the note first.");
  if (note.length > MAX_NOTE) throw new HttpError(400, `A note can be at most ${MAX_NOTE} characters.`);

  const stmts: InStatement[] = [];
  if (sets.length || note) stmts.push({ sql: `UPDATE enquiries SET ${[...sets, "updated_at = ?"].join(", ")} WHERE id = ?`, args: [...args, now, id] });
  for (const text of events) stmts.push({ sql: "INSERT INTO enquiry_notes (enquiry_id, kind, author_email, text, created_at) VALUES (?, 'event', ?, ?, ?)", args: [id, user.email, text, now] });
  if (note) stmts.push({ sql: "INSERT INTO enquiry_notes (enquiry_id, kind, author_email, text, created_at) VALUES (?, 'note', ?, ?, ?)", args: [id, user.email, note, now] });
  if (stmts.length) await c.batch(stmts, "write");
  const reply = await enquiryReply(c, id);
  if (!reply) throw new HttpError(404, "This enquiry isn't there any more.");
  return json({ ok: true, ...reply } satisfies EnquiryUpdated);
}
