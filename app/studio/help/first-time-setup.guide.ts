import type { Guide } from "./guide.js";

export default {
  id: "first-time-setup",
  title: "Setting up Studio for the first time",
  when: "The first sign-in on a new site uses the setup password chosen when the website was put online.",
  area: "Getting started",
  steps: [
    "On the sign-in page, type breakglass as the email and the setup password.",
    "Choose your own password straight away. The setup password then stops working.",
    "Add your colleagues under Team › Members, and set up the privacy notice under Team › Privacy notice.",
    "Locked out later? Whoever manages the website can set a new setup password, which works once.",
  ],
} satisfies Guide;
