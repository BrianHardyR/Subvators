import type { Guide } from "./guide.js";

export default {
  id: "replay-tours",
  title: "Seeing the tours again",
  when: "Home, New form and the form editor walk you through their parts on your first visit. You can see those tours again.",
  area: "Getting started",
  steps: [
    "Open Team › Help, or Team › You.",
    "Choose Replay the tours. Studio opens Home and starts its tour.",
    "New form's and the editor's tours show again the next time you open them.",
    "Any page's tour, any time: choose “How this works” at the top of the page. It walks you through that page without leaving it.",
  ],
} satisfies Guide;
