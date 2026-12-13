import type { Guide } from "./guide.js";

export default {
  id: "privacy",
  title: "What respondents are told",
  when: "Every form opens with a privacy notice, so people know who holds their answers and how to reach you.",
  area: "Team",
  steps: [
    "Open Team › Privacy notice (admins).",
    "Fill in who is responsible for the answers (your organisation) and a contact for privacy requests.",
    "Choose how long answers are kept. Older answers are then deleted automatically once a day.",
    "Preview what respondents see, then save. Forms show the notice straight away, in English and Kiswahili.",
  ],
} satisfies Guide;
