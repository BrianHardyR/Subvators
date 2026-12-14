import type { Guide } from "./guide.js";

export default {
  id: "connections",
  title: "Checking Studio's connections",
  when: "When answers don't seem to arrive, or AI help doesn't respond.",
  area: "Team",
  steps: [
    "Open Team › Connections. Studio checks the database and AI help straight away.",
    "Saving answers and forms should say Working. If it says Not working or Needs attention, read the note under it and tell the website manager.",
    "AI help says Not set up when the site has no AI key; drafting, translation and summaries are then switched off. Everything else still works.",
    "Choose Check again after a fix to see the new state.",
  ],
} satisfies Guide;
