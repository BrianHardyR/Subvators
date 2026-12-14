// Spreadsheet (CSV) cells, shared by the Studio download and its tests.

/** One cell. Text starting with = + - @, a tab or a carriage return gets a ' in front so a spreadsheet shows it
 *  rather than running it as a formula (a respondent could write "=HYPERLINK(...)"). Plain numbers, such as a
 *  negative latitude, are left as numbers. */
export function csvCell(v: unknown): string {
  let s = String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
