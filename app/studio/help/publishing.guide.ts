import type { Guide } from "./guide.js";

export default {
  id: "publishing",
  title: "Publishing, closing and deleting a form",
  when: "When a form is ready for real answers, when it should stop taking them, or when it is no longer needed.",
  area: "Forms",
  steps: [
    "Open the form, then Publishing. Choose Publish version N to put your latest changes live.",
    "If something looks wrong (a question with no choices, say), you're told first. Fix it, or publish anyway.",
    "Changes you make after publishing stay a draft until you publish again. Discard draft throws them away.",
    "Set a closing date to stop answers at a set time, or choose Close it now. Answers already sent stay.",
    "Reopen a closed form at any time to take answers again.",
    "A form with no answers can be deleted. One with answers must be closed first, and only an admin can delete it. Download a backup before you do.",
  ],
} satisfies Guide;
