import type { Guide } from "./guide.js";

export default {
  id: "enumerator-code",
  title: "Giving an enumerator their code",
  when: "A code is shown only once, when it is made. Here is how to hand it over safely.",
  area: "Team",
  steps: [
    "Tell them the code in person or by phone, or write it down for them. Don't post it in a group chat.",
    "Share the form link with them (Share opens a QR code they can scan).",
    "On their phone they open the link, choose “Enumerator? Sign in with your code”, and type the code once.",
    "Lost or shared code? Open their page and make a new code. The old one stops working; phones already signed in keep working.",
  ],
} satisfies Guide;
