// Dates as the person reading the dashboard lives them: the day in their own time zone (an interview at
// 01:00 in Nairobi belongs to that day, not to the day before in UTC).

const pad = (n: number): string => String(n).padStart(2, "0");

/** YYYY-MM-DD of a time (an ISO string or a Date) in this browser's time zone; "" when there is none. */
export function localDay(t: string | Date | null | undefined): string {
  if (!t) return "";
  const d = typeof t === "string" ? new Date(t) : t;
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Every day from first to last (both YYYY-MM-DD), in order. */
export function daysBetween(first: string, last: string): string[] {
  const [y, m, d] = first.split("-").map(Number);
  const out: string[] = [];
  for (const t = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1); localDay(t) <= last && out.length < 20_000; t.setDate(t.getDate() + 1)) out.push(localDay(t));
  return out;
}

/** "3 Mar" for a YYYY-MM-DD day. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
