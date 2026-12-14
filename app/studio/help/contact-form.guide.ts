import type { Guide } from "./guide.js";

export default {
  id: "contact-form",
  title: "Setting up the website's contact form",
  when: "When you want to change what the contact form on the website's contact page asks, its words, or switch it off.",
  area: "Team",
  steps: [
    "Open Team › Web settings and go to Contact form (you need the Website access).",
    "Switch the form on or off. On, the form is on its own page, subvators.org/contact, and the footer's button goes there. Off, that page shows the contact email and social links instead, and the footer's button writes an email.",
    "Under Buttons, set the header button and \"Partner with us\" to go to \"The contact page\" (they do unless someone changed them). Each enquiry notes which button led to the form.",
    "Write the page's heading, the short introduction, the words on the send button and the thank-you message people see after sending.",
    "Under Questions, choose which questions show and which must be answered, and change their words. Name and email are always asked.",
    "List the kinds of enquiry people choose from (up to 8). Renaming a kind keeps the enquiries already sent under it.",
    "Save. The website shows the changes within about 5 minutes; messages arrive in Team › Enquiries.",
  ],
} satisfies Guide;
