// Words and numbers as Studio shows them.
import type { Mode } from "../../shared/form.js";
import type { FormSummary } from "../../shared/api/forms.js";

/** "just now", "5 min ago", "yesterday", "3 days ago", or a date. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  if (s < 30 * 86400) return `${Math.round(s / 86400)} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** "1 answer", "3 answers". */
export const plural = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "Fri 31 Jan 2027, 17:00" in this device's time. */
export const when = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** An ISO time as the value a datetime-local box shows, in this device's time. */
export function localInput(iso: string): string {
  const d = new Date(iso), pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MODE_NAMES: Record<Mode, string> = { interviewer: "Interviewer-led", self: "Self-completed", both: "Respondents and enumerators" };

/** A form's status as a badge: text, and whether it is taking answers. */
export function statusOf(f: Pick<FormSummary, "status" | "published" | "latest">): { text: string; live: boolean } {
  if (f.status === "closed") return { text: "Closed", live: false };
  if (!f.published) return { text: "Draft", live: false };
  if (f.latest > f.published) return { text: `Live · draft v${f.latest}`, live: true };
  return { text: "Live", live: true };
}

/** The address respondents open: the main link, or a tracked link with its code. */
export const formLink = (formId: string, code?: string): string =>
  `${location.origin}/s/${encodeURIComponent(formId)}${code ? `?l=${code}` : ""}`;

/** A team role as people read it. */
export const roleName = (role: string): string => (role === "admin" ? "Admin" : "Member");
