import type { Guide } from "./guide.js";

export default {
  id: "first-form",
  title: "Making your first form",
  when: "Start a form: let AI draft it from a brief, start from the sample, or write it yourself.",
  area: "Getting started",
  steps: [
    "Open Forms and choose New form.",
    "Give it a link name, like “radio-listeners-2027”. It becomes the end of the form's address (/s/radio-listeners-2027) and can't be changed later.",
    "Choose who fills it in: enumerators with codes, anyone with the link, or both.",
    "To have AI draft it, describe the survey or paste your questionnaire (or attach it as a PDF, up to 3 MB), then choose Draft the form with AI. It takes about a minute. Or choose Start blank, or Start from the sample.",
    "Read the AI comments beside the questions, change anything, and resolve each comment once you've read it.",
    "Choose Save draft (or press Ctrl+S, Cmd+S on a Mac). Until you save, your changes are kept only on this device: if you close the tab, open the form again to pick up where you left off.",
    "After saving, choose Test to try the form on your own phone. Test answers are kept apart from real ones.",
    "When it's ready, open the form's Publishing page to publish it and share the link.",
  ],
} satisfies Guide;
