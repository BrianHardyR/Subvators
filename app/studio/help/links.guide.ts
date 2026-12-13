import type { Guide } from "./guide.js";

export default {
  id: "links",
  title: "Tracked links: where answers come from",
  when: "When you share a form in several places and want to know which place brings the answers.",
  area: "Forms",
  steps: [
    "Open the form, then Links. The main link counts answers that came through no tracked link.",
    "Choose New link and name where you'll share it, like a WhatsApp group or a poster at the clinic.",
    "Share that link, or save its QR code to print. Each link counts how many people opened it and answered.",
    "Stop a link when that place is done. It still opens the form, but new answers count under the main link.",
    "Insights can split answers by link, so you can compare places.",
  ],
} satisfies Guide;
