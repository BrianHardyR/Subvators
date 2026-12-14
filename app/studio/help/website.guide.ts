import type { Guide } from "./guide.js";

export default {
  id: "website",
  title: "Changing the website's buttons and links",
  when: "When the website's buttons, contact email, social links or footer links need to change, without waiting for a developer.",
  area: "Team",
  steps: [
    "Open Team › Web settings (you need the Website access; admins have it).",
    "Under Buttons, change the words on each button and choose where it goes: the contact page, a part of the homepage, a web address, an email or a phone number.",
    "Under Contact, set the contact email (shown on the contact page and in the footer; search engines show it too) and the words on the footer's button, which goes to the contact page.",
    "Add the social networks you use under Social links; leave the others empty and they are hidden. Add up to four more footer links.",
    "Under Contact form, choose what the contact page's form asks and its words, or switch it off (its own guide, Setting up the website's contact form, has the details).",
    "Check How it looks, then Save. The website shows the changes within about 5 minutes; open it with View the website or View the contact page.",
  ],
} satisfies Guide;
