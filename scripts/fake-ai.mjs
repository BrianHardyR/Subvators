// Local stand-in for the Anthropic API, for trying Studio's AI buttons without an API key or spend.
// Used only by scripts/dev-server.mjs when FAKE_AI=1. Never deployed (scripts/ is in .vercelignore).
import { readFileSync } from "node:fs";
import { setFetchForTests } from "../api/_lib/ai.js";

const sample = JSON.parse(readFileSync(new URL("../studio/samples/ref-fmkk-sample.json", import.meta.url)));
const flat = (t) => (t ? t.en : null);
const draft = {
  title: sample.title.en,
  intro: flat(sample.intro),
  notes: [
    { question: sample.questions[5].id, text: "The original has no answer scale; I used a 0 to 10 score. Confirm with the team." },
    { question: sample.questions[6].id, text: "Asks two things at once (heard and understood). Consider splitting it." },
    { question: sample.questions[6].id, text: "\u201cImpacted\u201d may be hard to translate; \u201cchanged\u201d is plainer." },
    { question: null, text: "About 12 minutes per interview at this length." },
  ],
  questions: sample.questions.slice(0, 8).map((q) => ({
    id: q.id, type: q.type, text: q.text.en, note: flat(q.note), required: Boolean(q.required), role: q.role || null,
    options: (q.options || []).map((o) => ({ id: o.id, label: o.label.en })), other: Boolean(q.other),
    showIf: q.showIf ? { question: Object.keys(q.showIf)[0], answers: [].concat(Object.values(q.showIf)[0]) } : null,
    endIf: q.endIf || [], min: null, max: null,
  })),
};

function replyFor(body) {
  const props = body.output_config.format.schema.properties;
  const text = JSON.stringify(body.messages[0].content);
  if (props.items) {
    const raw = typeof body.messages[0].content === "string" ? body.messages[0].content : "";
    const items = JSON.parse(raw.slice(raw.lastIndexOf("\n[")));
    return { items: items.map((i) => ({ key: i.key, text: "[sw] " + i.text })) };
  }
  if (props.themes) {
    const n = (text.match(/\\n\d+: /g) || []).length;
    const idx = [...Array(n).keys()];
    return { themes: [
      { name: "Water and sanitation", description: "Answers about water points, distance and latrines.", items: idx.filter((i) => i % 3 === 0) },
      { name: "Health services", description: "Clinics, medicine and the cost of care.", items: idx.filter((i) => i % 3 === 1) },
      { name: "Radio programmes", description: "Requests for specific shows or times.", items: idx.filter((i) => i % 3 === 2) },
    ], note: null };
  }
  if (props.summary) return { summary: "Made-up explanation for local testing: the strongest link is with the first predictor.", points: ["Point one from the fake AI.", "Point two from the fake AI."], cautions: ["This is canned text, not a real explanation."] };
  if (props.question) return { question: { id: "call_in", type: "score", text: "How would you rate the call-in shows?", note: null, required: true, role: null, options: [], other: false, showIf: null, endIf: [], min: null, max: null }, note: text.includes("call") ? null : "Check the wording." };
  return draft;
}

setFetchForTests(async (url, init) => {
  const body = JSON.parse(init.body);
  await new Promise((r) => setTimeout(r, 400));
  const out = JSON.stringify(replyFor(body));
  const events = [
    ["message_start", { type: "message_start", message: { id: "msg_fake", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: out } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
});
console.log("FAKE_AI=1: Studio's AI buttons use canned replies.");
