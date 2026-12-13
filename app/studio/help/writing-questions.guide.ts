import type { Guide } from "./guide.js";

export default {
  id: "writing-questions",
  title: "Writing questions and answers",
  when: "Edit questions, answers, ratings and scales, translations, and which questions show when.",
  area: "Forms",
  steps: [
    "Open the form and choose Edit. Each question is a card: its words, the type of answer, and whether it's required.",
    "Answers: press Enter to go to the next answer (Enter on the last one adds a new answer). Paste a list to make one answer per line; numbering and bullets are removed. Empty answer boxes are dropped when you save.",
    "Scales list their answers lowest first. “Use a common scale…” fills in a ready set, such as agreement, satisfaction or how often.",
    "Ratings let people pick a number: 0 to 10, 1 to 5, 1 to 7, 1 to 10, or any other range of up to 21 numbers, with optional words for each end.",
    "Duplicate copies a question just below it. Up and Down reorder questions; a question can't move above the one it depends on.",
    "Under More: a note for the enumerator, Only show this question if (an earlier answer), End the interview if the answer is, and the short name used in results.",
    "Add a question at the bottom: describe it in a few words and let AI draft it, or add a blank one.",
    "Languages: pick one to add, and AI drafts the translation. A fluent speaker must read every text and choose Mark as checked before the form can be published.",
    "Save draft checks the form. Anything listed under To check must be fixed (or read) before saving or publishing.",
  ],
} satisfies Guide;
