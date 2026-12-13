import type { Guide } from "./guide.js";

export default {
  id: "backup",
  title: "Keeping a backup",
  when: "Forms and answers live in the database, not the website. A backup is a copy you keep yourself.",
  area: "Team",
  steps: [
    "Open Team › Your data (admins) to see how many forms and answers are stored.",
    "Choose Download a full backup. It is one file with every form and answer, and no passwords.",
    "Keep it somewhere private: it holds people's answers.",
    "Download one before deleting a form or shortening how long answers are kept.",
  ],
} satisfies Guide;
