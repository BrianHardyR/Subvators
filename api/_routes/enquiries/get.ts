// GET /api/enquiries/get?id= - one enquiry with its notes and history ("enquiries" scope). The first time
// anyone opens it, it stops counting as unread.
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, error } from "../../_lib/http.js";
import { enquiryReply } from "../../_lib/enquiries.js";

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "enquiries" });
  const id = String(new URL(request.url).searchParams.get("id") || "").slice(0, 40);
  await c.execute({ sql: "UPDATE enquiries SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND read_at IS NULL", args: [id] });
  const reply = await enquiryReply(c, id);
  return reply ? json(reply) : error(404, "This enquiry isn't there any more. It may have been deleted.");
}
