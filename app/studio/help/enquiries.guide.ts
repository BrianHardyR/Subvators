import type { Guide } from "./guide.js";

export default {
  id: "enquiries",
  title: "Working on enquiries from the website",
  when: "When someone has written through the contact form on the website's contact page and the team needs to answer, follow up and keep track.",
  area: "Team",
  steps: [
    "Open Team › Enquiries (you need the Enquiries access). New messages arrive by themselves, with a dot until someone opens them; Home shows how many are new.",
    "Use the pills to see one stage or kind, or search by name or organisation. Open a message to read it in full.",
    "Reply by email or phone with the buttons on its page, then move it on: Contacted, In conversation, and finally Won or Not a fit. Its first reply time is noted for the dashboard.",
    "Give it an owner and a day to follow up; Home lists follow-ups that are overdue. Add notes so the team knows what was said. Changing these needs Work on enquiries.",
    "Each enquiry shows where it came from: the page (/contact), the button that led there, the site before and any campaign in the link. Enquiries dashboard shows where messages come from, which kinds turn into partnerships, how quickly the team replies, and how much spam the form turned away.",
    "These are partner contacts, kept apart from survey answers. “Not a fit” enquiries are deleted after the time set under Web settings › Contact form.",
  ],
} satisfies Guide;
