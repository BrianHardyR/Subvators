import type { Guide } from "./guide.js";

export default {
  id: "field-team",
  title: "Running a field team",
  when: "Enumerators interview people for you; each has one code that works on every form they're assigned to.",
  area: "Team",
  steps: [
    "Open Team › Enumerators and choose Add.",
    "Type their name as the team knows them, and tick the forms they will collect answers for.",
    "Give them their code and the form links. They enter the code once on each phone.",
    "Change their forms at any time on their page; the same code keeps working.",
    "Stop someone to end their code on every form at once. Answers they already sent are kept, and you can restart them later.",
  ],
} satisfies Guide;
