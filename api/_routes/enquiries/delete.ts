// POST /api/enquiries/delete {id} - delete an enquiry with its notes and history ("enquiries.manage").
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, logEvent, readJson, HttpError } from "../../_lib/http.js";
import type { EnquiryDeleted } from "../../../shared/api/enquiries.js";

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 2_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "enquiries.manage" });
  const id = String(body.id || "").slice(0, 40);
  const res = await c.batch([
    { sql: "DELETE FROM enquiry_notes WHERE enquiry_id = ?", args: [id] },
    { sql: "DELETE FROM enquiries WHERE id = ?", args: [id] },
  ], "write");
  if (!Number(res[1]?.rowsAffected)) throw new HttpError(404, "This enquiry isn't there any more.");
  await logEvent(c, "info", "enquiry deleted", { id, by: user.email });
  return json({ ok: true } satisfies EnquiryDeleted);
}
