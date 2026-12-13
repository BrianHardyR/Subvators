// The form format: validation of form definitions and of incoming answers.
// See docs/SURVEYS_SPEC.md section 8.

export const TYPES = ["one", "many", "text", "number", "scale", "score", "consent"];
export const ROLES = ["gender", "age", "place", "status"]; // built-in respondent details; forms can add their own
const ID = /^[a-z][a-z0-9_]{0,39}$/;
const FORM_ID = /^[a-z0-9][a-z0-9-]{2,63}$/;
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const hasOptions = (q) => q.type === "one" || q.type === "many" || q.type === "scale";
// A rating ("score") question runs from min to max; older forms have neither and mean 0 to 10.
export const scoreMin = (q) => (Number.isInteger(q.min) ? q.min : 0);
export const scoreMax = (q) => (Number.isInteger(q.max) ? q.max : 10);

// Returns { errors: [...], warnings: [...] }. A form with errors cannot be saved; warnings block publishing.
// Who fills a form in: enumerators with codes, respondents with the link, or both.
export const MODES = ["interviewer", "self", "both"];
// The forms table keeps mode 'interviewer' or 'self'; a form for both is 'interviewer' with self_link = 1.
export const modeSql = (alias = "") => `CASE WHEN ${alias}self_link = 1 THEN 'both' ELSE ${alias}mode END`;
export const storedMode = (mode) => ({ mode: mode === "self" ? "self" : "interviewer", selfLink: mode === "both" ? 1 : 0 });
export const usesCodes = (mode) => mode === "interviewer" || mode === "both";
export const usesLink = (mode) => mode === "self" || mode === "both";

export function checkDefinition(def) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  if (!def || typeof def !== "object") return { errors: ["The form is empty."], warnings };
  if (!FORM_ID.test(def.id || "")) err("The link name must be 3 to 64 lowercase letters, numbers or hyphens.");
  if (!MODES.includes(def.mode)) err('Mode must be "interviewer", "self" or "both".');
  const langs = Array.isArray(def.languages) && def.languages.length ? def.languages : null;
  if (!langs) err("List at least one language; the first is the default.");
  else for (const l of langs) if (!LANG.test(l)) err(`"${l}" is not a language code (use codes like en, sw, ar).`);
  const main = langs ? langs[0] : "en";
  const text = (t, where) => {
    if (!t || typeof t !== "object" || !String(t[main] || "").trim()) { err(`${where} needs ${main} text.`); return; }
    for (const l of langs || []) if (l !== main && !String(t[l] || "").trim()) warnings.push(`${where} has no ${l} translation.`);
  };
  text(def.title, "The form title");
  if (!Array.isArray(def.questions) || !def.questions.length) { err("Add at least one question."); return { errors, warnings }; }

  const seen = new Map();
  def.questions.forEach((q, i) => {
    const where = `Question ${i + 1}${q && q.id ? ` (${q.id})` : ""}`;
    if (!q || typeof q !== "object") return err(`${where} is empty.`);
    if (!ID.test(q.id || "")) err(`${where}: the short name must start with a letter and use only lowercase letters, numbers and _.`);
    else if (seen.has(q.id)) err(`${where}: the short name "${q.id}" is used by another question too.`);
    if (!TYPES.includes(q.type)) err(`${where}: type must be one of ${TYPES.join(", ")}.`);
    text(q.text, where);
    // A respondent detail is one of the built-in ROLES, or a detail this form defines itself
    // (any short name, usually the question's own).
    if (q.role && !ID.test(String(q.role))) err(`${where}: the respondent detail needs a short name of lowercase letters, numbers and _.`);
    if (q.other && q.type !== "one" && q.type !== "many") err(`${where}: only one-answer and several-answer questions can have "Other".`);
    if (hasOptions(q)) {
      if (!Array.isArray(q.options) || q.options.length < 2) err(`${where}: give at least two answer options.`);
      else {
        const ids = new Set();
        q.options.forEach((o, j) => {
          if (!o || !ID.test(o.id || "")) err(`${where}, option ${j + 1}: its short name must start with a letter and use lowercase letters, numbers and _.`);
          else if (ids.has(o.id)) err(`${where}: two answer options share the short name "${o.id}".`);
          else ids.add(o.id);
          text(o && o.label, `${where}, option ${j + 1}`);
        });
      }
    }
    if (q.type === "score") {
      // A rating runs from min to max in whole steps (0 to 10 unless set), at most 21 buttons.
      const lo = q.min ?? 0, hi = q.max ?? 10;
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 100) err(`${where}: a rating's ends must be whole numbers from 0 to 100.`);
      else if (hi <= lo) err(`${where}: a rating's highest number must be above its lowest.`);
      else if (hi - lo > 20) err(`${where}: a rating can have at most 21 numbers to pick from.`);
      if (q.lowLabel != null) text(q.lowLabel, `${where}, label for the lowest number`);
      if (q.highLabel != null) text(q.highLabel, `${where}, label for the highest number`);
    }
    if (q.type === "number") {
      if (q.min != null && typeof q.min !== "number") err(`${where}: min must be a number.`);
      if (q.max != null && typeof q.max !== "number") err(`${where}: max must be a number.`);
    }
    if (q.showIf) {
      const entries = Object.entries(q.showIf);
      if (entries.length !== 1) err(`${where}: "only show if" must name exactly one earlier question.`);
      for (const [ref, want] of entries) {
        const target = seen.get(ref);
        if (!target) { err(`${where}: "only show if" refers to "${ref}", which is not an earlier question.`); continue; }
        const wanted = Array.isArray(want) ? want : [want];
        const valid = target.type === "consent" ? ["yes", "no"] : (target.options || []).map((o) => o.id);
        for (const w of wanted) if (!valid.includes(w)) err(`${where}: "only show if" uses "${w}", which is not an answer to ${ref}.`);
      }
    }
    if (Array.isArray(q.endIf)) {
      const valid = q.type === "consent" ? ["yes", "no"] : (q.options || []).map((o) => o.id);
      for (const w of q.endIf) if (!valid.includes(w)) err(`${where}: "end the form if" uses "${w}", which is not one of its answers.`);
    }
    if (q && q.id) seen.set(q.id, q);
  });
  if (def.needsCheck !== undefined && !Array.isArray(def.needsCheck)) err("needsCheck must be a list of language codes.");
  for (const l of Array.isArray(def.needsCheck) ? def.needsCheck : []) if ((langs || []).includes(l)) warnings.push(`The ${l} translation was drafted by AI and hasn't been checked by a team member yet.`);
  if (def.mode !== "self" && !def.questions.some((q) => q.type === "consent")) warnings.push("Interviewer-led forms should start with a consent question.");
  return { errors, warnings };
}

// Is a question shown, given the answers so far?
export function isShown(q, answers) {
  if (!q.showIf) return true;
  const [[ref, want]] = Object.entries(q.showIf);
  const wanted = Array.isArray(want) ? want : [want];
  const a = answers[ref];
  return Array.isArray(a) ? a.some((v) => wanted.includes(v)) : wanted.includes(a);
}

// Checks one response against its form version. Returns { clean } with only known, valid answers, or { error }.
export function cleanAnswers(def, answers) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return { error: "Answers are missing." };
  const clean = {};
  for (const q of def.questions) {
    if (!isShown(q, clean)) continue;
    const a = Object.hasOwn(answers, q.id) ? answers[q.id] : undefined;
    if (a === undefined || a === null || a === "") continue;
    const optionIds = (q.options || []).map((o) => o.id);
    if (q.type === "one" || q.type === "scale") {
      if (q.other && a === "other") clean[q.id] = a;
      else if (!optionIds.includes(a)) return { error: `"${a}" is not an answer to ${q.id}.` };
      else clean[q.id] = a;
    } else if (q.type === "many") {
      if (!Array.isArray(a)) return { error: `${q.id} expects a list of answers.` };
      const bad = a.find((v) => !optionIds.includes(v) && !(q.other && v === "other"));
      if (bad) return { error: `"${bad}" is not an answer to ${q.id}.` };
      clean[q.id] = [...new Set(a)];
    } else if (q.type === "consent") {
      if (a !== "yes" && a !== "no") return { error: `${q.id} must be yes or no.` };
      clean[q.id] = a;
    } else if (q.type === "score") {
      const n = Number(a), lo = scoreMin(q), hi = scoreMax(q);
      if (!Number.isInteger(n) || n < lo || n > hi) return { error: `${q.id} must be a whole number from ${lo} to ${hi}.` };
      clean[q.id] = n;
    } else if (q.type === "number") {
      const n = Number(a);
      if (!Number.isFinite(n) || (q.min != null && n < q.min) || (q.max != null && n > q.max)) return { error: `${q.id} is out of range.` };
      clean[q.id] = n;
    } else if (q.type === "text") {
      clean[q.id] = String(a).slice(0, 4000);
    }
    const other = Object.hasOwn(answers, q.id + "_other") ? answers[q.id + "_other"] : undefined;
    if (q.other && other && (clean[q.id] === "other" || (Array.isArray(clean[q.id]) && clean[q.id].includes("other")))) clean[q.id + "_other"] = String(other).slice(0, 1000);
  }
  return { clean };
}

// Strips nothing secret today, but keeps the public shape explicit for the phone form.
export function publicDefinition(def, version) {
  return { id: def.id, version, mode: def.mode, languages: def.languages, languageNames: def.languageNames || {}, title: def.title, intro: def.intro || null, questions: def.questions };
}

// A form is closed when the team closed it, or once its scheduled closing time (closes_at) has passed.
// Worked out on every request, so a schedule needs no background job. `at` is when it closed.
export function closedState(row, now = Date.now()) {
  if (!row) return { closed: false, at: null };
  if (row.status === "closed") return { closed: true, at: row.closed_at || row.closes_at || "" };
  if (row.status === "published" && row.closes_at && Date.parse(row.closes_at) <= now) return { closed: true, at: row.closes_at };
  return { closed: false, at: null };
}
