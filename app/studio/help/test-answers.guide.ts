import type { Guide } from "./guide.js";

export default {
  id: "test-answers",
  title: "Trying Insights with test answers",
  when: "Before real answers arrive, to check that the questions give you the charts and numbers you need.",
  area: "Forms",
  steps: [
    "Open the form, then Test answers, and choose Add 300 test answers.",
    "Insights opens with the test answers. They are made up and marked as tests.",
    "If a chart isn't useful, change the question in the editor and add test answers again.",
    "Choose Remove all test answers when you're done. Real answers are never touched.",
  ],
} satisfies Guide;
