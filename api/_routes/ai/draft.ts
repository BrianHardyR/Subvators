// POST /api/ai/draft {id, mode, brief?, pdf?} - Claude drafts a whole form from a description, a pasted
// questionnaire or a PDF (base64). Returns the draft for review; nothing is saved until the team saves it.
import { aiRoute } from "../../_lib/ai-route.js";
import { draftForm, toDefinition, toNotes } from "../../_lib/ai.js";
import { checkDefinition } from "../../_lib/forms.js";
import { json, error } from "../../_lib/http.js";
import type { AiDraftReply } from "../../../shared/api/ai.js";

const FORM_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;

export async function POST(request: Request): Promise<Response> {
  return aiRoute(request, "forms", 4_000_000, async (body, { log }) => {
    const id = String(body.id || "").trim();
    const mode = body.mode === "self" || body.mode === "both" ? body.mode : "interviewer";
    const brief = String(body.brief || "").slice(0, 200_000).trim();
    const pdf = typeof body.pdf === "string" && body.pdf ? body.pdf : null;
    if (!FORM_ID.test(id)) return error(400, "Give the form a short id: 3 to 64 lowercase letters, numbers or hyphens.");
    if (!brief && !pdf) return error(400, "Describe the survey, paste the questionnaire, or attach a PDF.");
    const { data, usage } = await draftForm({ brief, pdf, mode });
    const definition = toDefinition(data, { id, mode });
    const { errors, warnings } = checkDefinition(definition);
    await log("AI drafted a form", usage, { form: id, questions: definition.questions.length });
    return json({ definition, notes: toNotes(data.notes, definition), errors, warnings } satisfies AiDraftReply);
  });
}
