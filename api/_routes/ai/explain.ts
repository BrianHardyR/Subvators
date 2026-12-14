// POST /api/ai/explain {model} - Claude explains a fitted model's results table in plain language.
// Only the results (labels, odds ratios or coefficients, intervals, p-values, counts) are sent; no answers.
import { createHash } from "node:crypto";
import { aiRoute } from "../../_lib/ai-route.js";
import { explainModel } from "../../_lib/ai.js";
import { json, error } from "../../_lib/http.js";
import { one } from "../../_lib/db.js";
import type { AiExplainReply, AiExplanation } from "../../../shared/api/ai.js";

// A results table as Insights sends it; every part is checked and trimmed before it goes to the AI.
type SentRow = { question?: unknown; answer?: unknown; reference?: unknown; estimate?: unknown; low?: unknown; high?: unknown; p?: unknown; count?: unknown };
type SentModel = { kind?: unknown; outcome?: unknown; respondents?: unknown; leftOut?: unknown; fit?: unknown; filters?: unknown; warnings?: unknown; rows?: unknown };

export async function POST(request: Request): Promise<Response> {
  return aiRoute(request, "results", 30_000, async (body, { c, log }) => {
    const m = body.model as SentModel | null | undefined;
    const rows = m && typeof m === "object" && Array.isArray(m.rows) ? (m.rows as (SentRow | null)[]) : [];
    if (!m || !rows.length || rows.length > 60) return error(400, "Run a model first, then ask for an explanation.");
    const model = {
      kind: m.kind === "linear" ? "linear" : "logistic",
      outcome: String(m.outcome || "").slice(0, 300),
      respondents: Number(m.respondents) || 0,
      leftOut: Number(m.leftOut) || 0,
      fit: String(m.fit || "").slice(0, 200),
      filters: String(m.filters || "").slice(0, 500),
      warnings: (Array.isArray(m.warnings) ? (m.warnings as unknown[]) : []).map((w) => String(w).slice(0, 300)).slice(0, 10),
      rows: rows.map((row) => { const r = row ?? {}; return { question: String(r.question || "").slice(0, 300), answer: r.answer == null ? null : String(r.answer).slice(0, 120), reference: r.reference == null ? null : String(r.reference).slice(0, 120), estimate: Number(r.estimate), low: Number(r.low), high: Number(r.high), p: Number(r.p), count: r.count == null ? null : Number(r.count) }; }),
    };
    const cacheKey = createHash("sha256").update(JSON.stringify(["explain", model])).digest("hex");
    const cached = await one<{ result: string }>(c, "SELECT result FROM ai_cache WHERE key = ?", [cacheKey]);
    if (cached) return json({ ...(JSON.parse(cached.result) as AiExplanation), cached: true } satisfies AiExplainReply);
    const { explanation, usage } = await explainModel({ model });
    await c.execute({ sql: "INSERT OR REPLACE INTO ai_cache (key, kind, result) VALUES (?, 'explain', ?)", args: [cacheKey, JSON.stringify(explanation)] });
    await log("AI explained a model", usage, { rows: model.rows.length });
    return json({ ...explanation, cached: false } satisfies AiExplainReply);
  });
}
