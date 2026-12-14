// GET  /api/website/settings            - the public website's settings (the "website" scope)
// POST /api/website/settings {settings} - save them (the "website" scope). The homepage shows them within
//   about 5 minutes (its CDN copy is kept that long; see api/_lib/website.ts). Refused with every problem
//   by field when something isn't valid (shared/web-settings.ts checkWebSettings). The contact form's settings
//   are part of them; settings sent without a contactForm keep the stored one.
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
  const given = body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? (body.settings as Record<string, unknown>) : body.settings;
  const input = given && typeof given === "object" && !("contactForm" in given) ? { ...given, contactForm: (await getWebSettings(c)).settings.contactForm } : given;
  const checked = checkWebSettings(input);
  if (!checked.ok) return json({ error: checked.problems[0]?.message ?? "Check the settings.", problems: checked.problems } satisfies WebSettingsRefused, 400);
  await c.execute({ sql: `INSERT INTO app_settings (key, value, updated_by) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  args: [SETTINGS_KEY, JSON.stringify(checked.settings), user.email] });
  await logEvent(c, "info", "web settings saved", { by: user.email, contactForm: checked.settings.contactForm.enabled });
  return json({ ok: true, ...(await current(c)) } satisfies WebSettingsSaved);
}
