// POST /api/ai/themes {form, question, version, test, other} - Claude groups written answers into themes.
// The server reads the answers itself (consented answers only). other=true groups a choice question's
// "Other, please specify" answers. Replies are cached, so asking again for the same answers is instant.
// The latest grouping for each question (and version / test choice) is also saved under savedKey and sent
// with the Insights data, so it stays on the page until someone regenerates it (fresh: true).
import { createHash } from "node:crypto";
import { aiRoute } from "../../_lib/ai-route.js";
import { groupThemes } from "../../_lib/ai.js";
import { json, error } from "../../_lib/http.js";
import { all as allRows, one } from "../../_lib/db.js";
import type { FormDefinition } from "../../../shared/form.js";
import type { AiThemesReply, AiTheme } from "../../../shared/api/ai.js";

const MAX_TEXTS = 400;

export async function POST(request: Request): Promise<Response> {
  return aiRoute(request, "results", 10_000, async (body, { c, log }) => {
    const form = String(body.form || ""), qid = String(body.question || "");
    const test = body.test ? 1 : 0;
    const all = body.version === "all";
    const version = Number(body.version);
    const where = all ? "form_id = ? AND is_test = ?" : "form_id = ? AND is_test = ? AND version = ?";
    const args = all ? [form, test] : [form, test, version];
    const defRow = await one<{ definition: string }>(c, all
      ? "SELECT definition FROM form_versions WHERE form_id = ? ORDER BY version DESC LIMIT 1"
      : "SELECT definition FROM form_versions WHERE form_id = ? AND version = ?", all ? [form] : [form, version]);
    if (!defRow) return error(404, "No form with that id.");
    const def = JSON.parse(defRow.definition) as FormDefinition, main = def.languages[0] ?? "en";
    const q = def.questions.find((x) => x.id === qid);
    if (!q) return error(400, "That question isn't in this form.");
    const other = Boolean(body.other);
    if (other ? !q.other : q.type !== "text") return error(400, other ? "That question has no “Other” answer." : "Only written-answer questions can be grouped.");
    const key = other ? qid + "_other" : qid;
    const rows = (await allRows<{ uid: string; t: string | number | null }>(c, `SELECT uid, json_extract(answers, '$.' || ?) AS t FROM responses WHERE ${where} AND consent = 1 ORDER BY received_at`, [key, ...args]))
      .map((r) => ({ uid: r.uid, t: String(r.t ?? "").trim() })).filter((r) => r.t);
    if (rows.length < 5) return error(400, "There need to be at least 5 written answers to group.");
    const used = rows.slice(-MAX_TEXTS);
    const otherOf = other ? (q.options || []).map((o) => (o.label && o.label[main]) || o.id).join("; ") : null;
    const question = (q.text && q.text[main]) || qid;
    const cacheKey = createHash("sha256").update(JSON.stringify(["themes", question, otherOf, used.map((r) => r.t)])).digest("hex");
    const cached = body.fresh ? undefined : await one<{ result: string }>(c, "SELECT result FROM ai_cache WHERE key = ?", [cacheKey]);
    let result: { themes: AiTheme[]; note: string | null };
    if (cached) result = JSON.parse(cached.result) as typeof result;
    else {
      const { themes, note, usage } = await groupThemes({ question, texts: used.map((r) => r.t), otherOf });
      result = { themes, note };
      await c.execute({ sql: "INSERT OR REPLACE INTO ai_cache (key, kind, result, form_id) VALUES (?, 'themes', ?, ?)", args: [cacheKey, JSON.stringify(result), String(body.form || "") || null] });
      await log("AI grouped answers into themes", usage, { form, question: qid, answers: used.length });
    }
    // Theme items are numbers in `used`, so each one is there.
    const at = (i: number) => used[i] ?? { uid: "", t: "" };
    const out: AiThemesReply = {
      question: qid, other, total: rows.length, grouped: used.length, cached: Boolean(cached), note: result.note, savedAt: new Date().toISOString(),
      themes: result.themes.map((t) => ({ name: t.name, description: t.description, uids: t.items.map((i) => at(i).uid), examples: t.items.slice(0, 3).map((i) => at(i).t) })),
    };
    await c.execute({ sql: "INSERT OR REPLACE INTO ai_cache (key, kind, result, form_id) VALUES (?, 'themes-saved', ?, ?)", args: [savedKey(form, key, test, all ? "all" : version), JSON.stringify(out), form] });
    return json(out);
  });
}

// One saved grouping per form, question ("q3" or "q3_other"), test answers or real, and version (or "all").
export const savedKey = (form: string, key: string, test: number | boolean, version: number | "all"): string => ["themes-saved", form, key, test ? 1 : 0, version].join("|");
