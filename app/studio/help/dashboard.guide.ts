import type { Guide } from "./guide.js";

export default {
  id: "dashboard",
  title: "Reading the dashboard",
  when: "When answers are coming in and you want to see what they say.",
  area: "Insights",
  steps: [
    "Open Insights and pick a form. Charts update by themselves as answers arrive.",
    "Progress shows how many answers came in against your sample targets, and which enumerators are sending.",
    "The collection shows when, where and by whom answers were collected, and which links they came through.",
    "Tap any bar, slice or place to filter every other chart by it, for example to see only women in Kakuma. Reset on a card clears its filter.",
    "Each question has its own card; switch between bars, pie, table and the other views on the card.",
    "Download gives every answer as a spreadsheet, with a note on what each column means.",
  ],
} satisfies Guide;
