import type { Guide } from "./guide.js";

export default {
  id: "who-answers",
  title: "Who fills in a form",
  when: "Choose between interviews by enumerators, people answering on their own, or both.",
  area: "Forms",
  steps: [
    "Interviewer-led: enumerators read the questions out and enter the answers. They sign in with a code you give them, so each answer shows who collected it. Interviews start with a consent question.",
    "Self-completed: anyone with the link answers on their own phone. Share the link, or a tracked link, to see where answers come from.",
    "Both: anyone with the link can answer, and enumerators can also sign in with a code to interview people who can't fill it in themselves.",
    "You choose when you make the form, and can change it in the editor under Form details › Who fills it in. Save, then publish again for the change to reach people.",
    "Give enumerators their codes from the form's Enumerators page, or from Team › Enumerators.",
  ],
} satisfies Guide;
