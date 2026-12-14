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
    "Tap any bar, slice or place to filter every other chart by it, for example to see only women in Kakuma. Drag across the map to filter to an area. The filters stay on as you move between sections; the bar at the top shows them, and its clear button removes them all.",
    "Each question has its own card; switch between bars, pie, table and the other views on the card. Break down by splits every card by another question and says whether the difference is likely to be chance.",
    "Written answers can be grouped into themes by AI. The question's card then shows the themes as a chart above the answers: tap a theme to read only its answers and filter every chart, or break the themes down by any question.",
    "Analysis lists the questions whose answers go together, and Models shows what goes with an outcome when other answers are taken into account. Dotted terms explain themselves when tapped.",
    "Live and Test switch between real answers and made-up test answers; the version menu picks a version of the form, or all of them together.",
    "Download gives every answer, or only those matching your filters, as a spreadsheet, with a note on what each column means.",
  ],
} satisfies Guide;
