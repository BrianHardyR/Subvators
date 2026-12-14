import type { Guide } from "./guide.js";

export default {
  id: "contact-form",
  title: "Setting up the website's contact form",
  when: "When you want to change what the contact form in the website's footer asks, its words, or switch it off.",
  area: "Team",
  steps: [
    "Open Team › Web settings and go to Contact form (you need the Website access).",
    "Switch the form on or off. Off, the footer shows only its email button and links.",
    "Write the heading, the short introduction, the words on the send button and the thank-you message people see after sending.",
    "Under Questions, choose which questions show and which must be answered, and change their words. Name and email are always asked.",
    "List the kinds of enquiry people choose from (up to 8). Renaming a kind keeps the enquiries already sent under it.",
    "Save. The website shows the changes within about 5 minutes; messages arrive in Team › Enquiries.",
  ],
} satisfies Guide;
