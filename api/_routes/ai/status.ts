// GET /api/ai/status - checks the ANTHROPIC_API_KEY set in Vercel works, without using any tokens:
// it only looks up the model, which is not billed. Team members only.
import Anthropic from "@anthropic-ai/sdk";
import { db } from "../../_lib/db.js";
import { requireUser } from "../../_lib/auth.js";
import { json } from "../../_lib/http.js";
import type { AiStatusReply } from "../../../shared/api/ai.js";

export { MODEL } from "../../_lib/ai.js";
import { MODEL } from "../../_lib/ai.js";

export async function GET(request: Request): Promise<Response> {
  await requireUser(request, await db());
  if (!process.env.ANTHROPIC_API_KEY) return json({ ok: false, reason: "ANTHROPIC_API_KEY is not set for this deployment." } satisfies AiStatusReply);
  try {
    const client = new Anthropic({ timeout: 15_000, maxRetries: 1 });
    const model = await client.models.retrieve(MODEL);
    return json({ ok: true, model: model.id, name: model.display_name } satisfies AiStatusReply);
  } catch (err) {
    let reason = "Could not reach the Anthropic API. Try again shortly.";
    if (err instanceof Anthropic.AuthenticationError) reason = "The API key was rejected. Check ANTHROPIC_API_KEY in Vercel.";
    else if (err instanceof Anthropic.PermissionDeniedError) reason = "The API key isn't allowed to use this model.";
    else if (err instanceof Anthropic.NotFoundError) reason = `The model ${MODEL} wasn't found for this key.`;
    else if (err instanceof Anthropic.RateLimitError) reason = "Rate limited. Try again in a minute.";
    else if (err instanceof Anthropic.APIConnectionError) reason = "Could not connect to the Anthropic API.";
    return json({ ok: false, reason } satisfies AiStatusReply);
  }
}
