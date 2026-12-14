// POST /api/ai/question {definition, ask} - Claude drafts one new question for a form ("Add a question about...").
import { aiRoute, isFormSent } from "../../_lib/ai-route.js";
import { draftQuestion, toQuestion } from "../../_lib/ai.js";
import { json, error } from "../../_lib/http.js";
import type { AiQuestionReply } from "../../../shared/api/ai.js";

export async function POST(request: Request): Promise<Response> {
  return aiRoute(request, "forms", 500_000, async (body, { log }) => {
    const def = body.definition;
    const ask = String(body.ask || "").trim().slice(0, 2000);
    if (!isFormSent(def)) return error(400, "Send the form with the request.");
    if (!ask) return error(400, "Say what the question should be about.");
    const { data, usage } = await draftQuestion({ def, ask });
    const question = toQuestion(data.question, def.languages[0] ?? "en");
    while (def.questions.some((q) => q.id === question.id)) question.id = (question.id + "_2").slice(0, 40);
    await log("AI drafted a question", usage, { form: def.id });
    return json({ question, note: data.note } satisfies AiQuestionReply);
  });
}
