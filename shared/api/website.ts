// Replies of the website endpoints (the "website" scope): the public website's settings.
import type { WebProblem, WebSettings } from "../web-settings.js";

/** GET /api/website/settings */
export type WebSettingsReply = { settings: WebSettings; defaults: WebSettings; updatedBy: string | null; updatedAt: string | null };
/** POST /api/website/settings {settings} */
export type WebSettingsSaved = { ok: true } & WebSettingsReply;
/** POST /api/website/settings when something isn't valid (status 400): the first message, and every problem by field. */
export type WebSettingsRefused = { error: string; problems: WebProblem[] };
