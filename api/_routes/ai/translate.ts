// POST /api/ai/translate {definition, language, languageName} - Claude drafts every text in another language.
// The language is marked "needs check" until a team member confirms it in Studio.
import { aiRoute, isFormSent } from "../../_lib/ai-route.js";
import { translateForm } from "../../_lib/ai.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";
import type { AiTranslateReply } from "../../../shared/api/ai.js";

const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

export async function POST(request: Request): Promise<Response> {
  return aiRoute(request, "forms", 500_000, async (body, { log }) => {
    const def = body.definition;
    const lang = String(body.language || "").trim();
    const languageName = String(body.languageName || lang).trim().slice(0, 60);
    if (!isFormSent(def)) return error(400, "Send the form with the request.");
    if (!LANG.test(lang)) return error(400, "Use a language code like sw, ar or so.");
    if (lang === def.languages[0]) return error(400, "That is already the form's main language.");
    const { def: definition, usage, missing } = await translateForm({ def, lang, languageName });
    const { errors, warnings } = checkDefinition(definition);
    await log("AI translated a form", usage, { form: def.id, lang });
    return json({ definition, missing, errors, warnings } satisfies AiTranslateReply);
  });
}
