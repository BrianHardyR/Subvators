// GET  /api/website/settings            - the public website's settings (the "website" scope)
// POST /api/website/settings {settings} - save them (the "website" scope). The homepage shows them within
//   about 5 minutes (its CDN copy is kept that long; see api/_lib/website.ts). Refused with every problem
//   by field when something isn't valid (shared/web-settings.ts checkWebSettings).
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json, readJson, logEvent } from "../../_lib/http.js";
import { getWebSettings, SETTINGS_KEY } from "../../_lib/website.js";
import { checkWebSettings, DEFAULT_WEB_SETTINGS } from "../../../shared/web-settings.js";
import type { WebSettingsRefused, WebSettingsReply, WebSettingsSaved } from "../../../shared/api/website.js";

async function current(c: Awaited<ReturnType<typeof db>>): Promise<WebSettingsReply> {
  const s = await getWebSettings(c);
  return { settings: s.settings, defaults: DEFAULT_WEB_SETTINGS, updatedBy: s.updatedBy, updatedAt: s.updatedAt };
}

export async function GET(request: Request): Promise<Response> {
  const c = await db();
  await requireUser(request, c, { scope: "website" });
  return json(await current(c));
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, 20_000);
  const c = await db();
  const user = await requireUser(request, c, { scope: "website" });
  const checked = checkWebSettings(body.settings);
  if (!checked.ok) return json({ error: checked.problems[0]?.message ?? "Check the settings.", problems: checked.problems } satisfies WebSettingsRefused, 400);
  // The contact form's settings (the next step) are kept as they are stored.
  const { contactForm } = await getWebSettings(c);
  await c.execute({ sql: `INSERT INTO app_settings (key, value, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  args: [SETTINGS_KEY, JSON.stringify({ ...checked.settings, contactForm }), user.email] });
  await logEvent(c, "info", "web settings saved", { by: user.email });
  return json({ ok: true, ...(await current(c)) } satisfies WebSettingsSaved);
}
