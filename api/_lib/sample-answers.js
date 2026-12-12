// Made-up answers for trying the Insights dashboard before fieldwork. Always stored as test answers.
import { isShown } from "./forms.js";

function rng(seed) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function makeAnswers(def, n, { seed = Date.now(), center = [3.745, 34.855], days = 14 } = {}) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  // Skew each question's answers a little so charts aren't flat; earlier options are a bit more likely.
  const weighted = (opts) => { const w = opts.map((_, i) => 1 / (1 + i * 0.45) + r() * 0.2); let t = w.reduce((a, b) => a + b) * r(); for (let i = 0; i < opts.length; i++) { t -= w[i]; if (t <= 0) return opts[i]; } return opts[opts.length - 1]; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const answers = {};
    let complete = true;
    for (const q of def.questions) {
      if (!isShown(q, answers)) continue;
      if (!q.required && r() < 0.25) continue;
      const ids = (q.options || []).map((o) => o.id);
      let a;
      if (q.type === "consent") a = r() < 0.95 ? "yes" : "no";
      else if (q.type === "one" || q.type === "scale") a = q.endIf && q.endIf.length && r() < 0.93 ? weighted(ids.filter((x) => !q.endIf.includes(x))) || weighted(ids) : weighted(ids);
      else if (q.type === "many") { a = ids.filter(() => r() < 0.4); if (!a.length) a = [weighted(ids)]; }
      else if (q.type === "score") a = Math.max(0, Math.min(10, Math.round(10 - r() * r() * 9)));
      else if (q.type === "number") a = Math.round((q.min ?? 0) + r() * ((q.max ?? 50) - (q.min ?? 0)));
      else if (q.type === "text") a = pick(["Made-up answer: the news in our language", "Made-up answer: health talks", "Made-up answer: music and greetings", "Made-up answer: programmes for youth", "Made-up answer: announcements reach everyone"]);
      if (q.other && a === "other") answers[q.id + "_other"] = pick(["Made-up other A", "Made-up other B"]);
      answers[q.id] = a;
      if (q.endIf && q.endIf.includes(a)) { complete = false; break; }
      if (r() < 0.004) { complete = false; break; }
    }
    const started = new Date(Date.now() - Math.floor(r() * days) * 86400e3 - Math.floor(r() * 8 * 3600e3));
    out.push({
      uid: "sample-" + seed.toString(36) + "-" + i,
      answers, complete,
      consent: answers[def.questions.find((q) => q.type === "consent")?.id] !== "no",
      started: started.toISOString(), finished: new Date(started.getTime() + (8 + r() * 15) * 60e3).toISOString(),
      lat: Math.round((center[0] + (r() - 0.5) * 0.04) * 1000) / 1000, lng: Math.round((center[1] + (r() - 0.5) * 0.05) * 1000) / 1000,
    });
  }
  return out;
}
