// Replies from the Studio AI endpoints (/api/ai/*), shared by the API and the Vue apps.
import type { FormDefinition, Question } from "../form.js";

/** Tokens used by one AI call, for the app log. */
export type AiUsage = { input: number; output: number; model: string };

/** A margin comment on a drafted form: about one question (its id), or the whole form (null). */
export type AiNote = { question: string | null; text: string };

/** One theme found in written answers; items are the answers' numbers in the list sent. */
export type AiTheme = { name: string; description: string; items: number[] };

/** A plain-language explanation of a fitted model. */
export type AiExplanation = { summary: string; points: string[]; cautions: string[] };

/** GET /api/ai/status */
export type AiStatusReply = { ok: true; model: string; name: string } | { ok: false; reason: string };

/** POST /api/ai/draft */
export type AiDraftReply = { definition: FormDefinition; notes: AiNote[]; errors: string[]; warnings: string[] };

/** POST /api/ai/question */
export type AiQuestionReply = { question: Question; note: string | null };

/** POST /api/ai/translate */
export type AiTranslateReply = { definition: FormDefinition; missing: number; errors: string[]; warnings: string[] };

/** POST /api/ai/explain */
export type AiExplainReply = AiExplanation & { cached: boolean };

/** A theme as shown in Insights: the answers in it (by response uid) and up to three examples. */
export type SavedTheme = { name: string; description: string; uids: string[]; examples: string[] };

/** POST /api/ai/themes; also saved and sent with the Insights data. */
export type AiThemesReply = {
  question: string; other: boolean; total: number; grouped: number; cached: boolean;
  note: string | null; savedAt: string; themes: SavedTheme[];
};
