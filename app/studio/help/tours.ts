// Each page's tour: what "How this works" walks through, in place, pointing at the page's real parts
// (app/lib/tour.ts). Steps whose part isn't on screen (hidden by scope, an empty list, another section) are
// skipped. Most steps point at a `data-tour="…"` mark in the page, so restyling a page doesn't break its tour.
// The last step offers the full written guide (one file per guide in this folder) when the tour names one.
// Home, New form and the editor also show their tour by themselves on a first visit (startTour without force).
import { useRoute, useRouter } from "vue-router";
import { runTour, type TourStep } from "@/lib/tour.js";

export type Tour = {
  label: string;
  /** The written guide the last step offers (app/studio/help/<guide>.guide.ts). */
  guide?: string;
  doneLabel?: string;
  steps: TourStep[];
};

const at = (mark: string): string => `[data-tour="${mark}"]`;
/** The page's one main action in the app bar (New form, Add member, Save…). */
const ACTION = ".apphead .headacts .button";
/** A form field by its input's id: its .field box, else a plain wrapper div, else the input itself. */
const field = (id: string) => (): Element | null => {
  const n = document.getElementById(id);
  if (!n) return null;
  const p = n.parentElement;
  return n.closest(".field") ?? (p && p.tagName === "DIV" && !p.className ? p : n);
};

export const TOURS = {
  home: {
    label: "Studio tour",
    doneLabel: "Start using Studio",
    steps: [
      { title: "Welcome to Studio", text: "This is where the team makes survey forms, sends them out and sees the results. This short tour shows you around; it takes under a minute." },
      { target: ".a-search", title: "Search everything", text: "Find a form, a question, a team member, or what people wrote in their answers. It understands meaning, so searching “radio reception” also finds “signal problems”." },
      { target: ".a-recent", title: "Your recent forms", text: "The forms worked on most recently. Tap one to open its page: answers, publishing, links and enumerators." },
      { target: ".a-tiles", title: "Make and run", text: "Start a form from scratch or let AI draft one from a brief, see every form, or look after the team and enumerators." },
      { target: '.tabbar a[href$="/forms"]', title: "Forms", text: "Every form in one list, with its status: draft, live or closed." },
      { target: '.tabbar a[href$="/insights"]', title: "Insights", text: "Charts for each form. Tap any chart to filter all the others, for example to see only women in Kakuma." },
      { target: '.tabbar a[href$="/team"]', title: "Team and settings", text: "Your account, the team, enumerators and settings, each in its own section. Every page has a “How this works” link that walks you through it like this, and the full guides are under Team › Help." },
    ],
  },

  // ---------- Forms ----------
  forms: {
    label: "Forms tour", guide: "first-form",
    steps: [
      { target: ACTION, title: "New form", text: "Start a form: let AI draft it from a brief, start from the sample, or write it yourself." },
      { target: at("forms-filter"), title: "Show some of them", text: "See only live forms, drafts or closed ones." },
      { target: at("forms-list"), title: "Every form", text: "Each form with its status, who fills it in and how many answers it has. The icon shows who answers (a sheet for self-completed, people for interviewer-led), and a dark tile means it is live. Tap one to open its page." },
    ],
  },
  "new-form": {
    label: "New form tour", guide: "first-form",
    steps: [
      { target: at("link-name"), title: "Name the link", text: "A short name like “radio-listeners-2027”. It becomes the end of the form's web address, so it can't be changed later." },
      { target: at("mode"), title: "Who fills it in", text: "Interviewer-led forms are read out by enumerators who sign in with a code. Self-completed forms are filled in by people on their own phones. Both: anyone with the link can answer, and enumerators can sign in with a code to interview people." },
      { target: at("brief"), title: "Let AI do the first draft", text: "Describe the survey or paste your questionnaire. AI drafts the questions and leaves short comments where it made a choice. You check and edit everything before anyone sees it." },
      { target: at("starts"), title: "Or start blank", text: "Prefer to write it yourself? Start blank and add questions one by one, or start from the sample to see a finished form." },
    ],
  },
  "who-answers": {
    label: "Who fills it in", guide: "who-answers",
    steps: [
      { target: at("mode"), title: "Who fills it in", text: "Interviewer-led: enumerators read the questions out and sign in with a code, so each answer shows who collected it. Self-completed: anyone with the link answers on their own phone. Both: anyone with the link can answer, and enumerators can also interview people. A change reaches people once you save and publish again." },
    ],
  },
  editor: {
    label: "Editor tour", guide: "writing-questions",
    steps: [
      { target: ".editor .cbar", title: "AI comments", text: "Where AI made a choice or spotted a problem, it leaves a short comment beside that question. Resolve each one once you've read it." },
      { target: ".editor .langs", title: "Languages", text: "Pick a language to edit its texts, or add one and AI drafts the translation. A fluent speaker must read it and mark it as checked before the form can be published." },
      { target: at("details"), title: "Form details", text: "The title and introduction people see first, and who fills the form in." },
      { target: ".editor .questions .qcard", title: "Questions", text: "Change the wording, answer options and whether a question is required. Use Up and Down to reorder. Under “More” you can show a question only to people it applies to." },
      { target: ".editor .addq", title: "Add a question", text: "Describe the question in a few words and let AI write it, or add a blank one." },
      { target: ".editor .problems", title: "To check", text: "What saving found. Anything under “Must fix” has to be fixed before saving or publishing." },
      { target: ".editor .bar", title: "Save, then test", text: "Save your work as a draft and try it on your own phone. When it's ready, publish it from the form's Publishing page. Changing a live form saves a new version, so answers already collected stay matched to the questions people saw." },
    ],
  },
  form: {
    label: "Form page tour", guide: "first-form",
    steps: [
      { target: ".fhead", title: "This form's page", text: "Its status and how many answers have come in. Everything to do with this one form starts here." },
      { target: at("form-actions"), title: "Quick actions", text: "Share its link, try the form on your own phone (answers you give while trying it are kept apart from real results), or open the live form." },
      { target: at("form-sections"), title: "Its sections", text: "Edit the questions, publish or close it, make tracked links, give enumerators their codes, try made-up test answers and open its Insights. Each opens its own page." },
    ],
  },
  publishing: {
    label: "Publishing tour", guide: "publishing",
    steps: [
      { target: at("pub-status"), title: "Status", text: "Whether people can answer now. Publish puts your latest version live; changes after that stay a draft until you publish again, or discard them. Close it now stops new answers; Reopen takes them again." },
      { target: at("pub-closing"), title: "Closing date", text: "Set a date and time and the form closes by itself, even if nobody is around. Answers already sent stay." },
      { target: ".danger-zone", title: "Delete", text: "A form with no answers can be deleted. One with answers must be closed first, and only an admin can delete it. Download a backup before you do." },
    ],
  },
  links: {
    label: "Links tour", guide: "links",
    steps: [
      { target: ACTION, title: "New link", text: "Make a link for each place you share the form, like a WhatsApp group or a poster at the clinic." },
      { target: at("links-main"), title: "The main link", text: "Counts the answers that came through no tracked link." },
      { target: at("links-tracked"), title: "Tracked links", text: "Each link with how many phones opened it and how many answered. No one is identified. Tap one for its QR code, to rename it or stop it." },
    ],
  },
  link: {
    label: "Link tour", guide: "links",
    steps: [
      { target: ".qr", title: "Its QR code", text: "People scan it to open the form through this link. Show it on your phone, or save it to print." },
      { target: at("link-actions"), title: "Share it", text: "Send the link or save the QR code, or copy the link to paste anywhere." },
      { target: at("link-manage"), title: "Rename or stop", text: "Rename changes the name the dashboard shows. A stopped link still opens the form, but new answers count under the main link." },
    ],
  },
  "new-link": {
    label: "New link tour", guide: "links",
    steps: [
      { target: at("new-link"), title: "Name it after the place", text: "Where you'll share it, like “WhatsApp: Bidibidi leaders”. Answers through it count under that name, and Insights can compare places." },
    ],
  },
  "form-enumerators": {
    label: "Enumerators tour", guide: "field-team",
    steps: [
      { target: ACTION, title: "Assign", text: "Put people from the field team on this form, or add someone new. Each enumerator has one code for all their forms." },
      { target: at("assigned"), title: "Who is on it", text: "Tap someone to take them off this form, or put them back. Their code keeps working on their other forms." },
    ],
  },
  assign: {
    label: "Assign tour", guide: "field-team",
    steps: [
      { target: at("assign-team"), title: "From your team", text: "Tick the people to put on this form. Their code starts working on it straight away." },
      { target: at("assign-new"), title: "Someone new", text: "Type their name to add them to the field team. They get one code, shown once, that works for every form you assign them." },
    ],
  },
  "test-answers": {
    label: "Test answers tour", guide: "test-answers",
    steps: [
      { target: at("test-add"), title: "Add test answers", text: "Makes 300 made-up answers that follow the latest version of the form and opens them in Insights, so you can check the charts before real answers arrive." },
      { target: at("test-remove"), title: "Remove them", text: "Takes every test answer away. Real answers are never touched." },
    ],
  },

  // ---------- Insights ----------
  insights: {
    label: "Insights tour", guide: "dashboard",
    steps: [
      { target: at("insights-list"), title: "Pick a form", text: "Each form with how many answers it has; a dark tile means answers have come in. Tap one to open its dashboard. The counts update by themselves." },
    ],
  },
  dashboard: {
    label: "Dashboard tour", guide: "dashboard",
    steps: [
      { target: ".ins .controls", title: "Which answers", text: "Live shows real answers, Test the made-up ones. The menu picks a version of the form, or all of them together; the last one changes the chart colours." },
      { target: ".ins .instabs", title: "Sections", text: "Progress, the collection, each question, analysis and the download. Filters you choose stay on as you move between them." },
      { target: ".ins .inslist", title: "Sections", text: "The collection, each question, analysis and the download. Filters you choose stay on as you move between them." },
      { target: at("ins-progress"), title: "Fieldwork progress", text: "How many interviews came in, against the sample targets you set, and what each enumerator has sent." },
      { target: ".ins .edit-targets", title: "Sample targets", text: "Say how many complete interviews you need, overall and by group, to track progress here." },
      { target: ".ins .filterbar", title: "Filters", text: "Tap any bar, slice or place to filter every chart by it. The number shows how many people match; the clear button removes every filter, and the download button saves the answers shown." },
      { target: ".ins .filterbar .bd", title: "Break down by", text: "Splits every chart by another question, and says whether a difference is likely to be chance." },
      { target: ".ins .card", title: "A chart", text: "Each card is one question or measure. Switch between bars, pie, table and the other views on the card; dotted terms explain themselves when tapped." },
      { target: ".ins .segtabs:not(.instabs)", title: "What's related, and models", text: "What's related lists the questions whose answers go together. Models shows what goes with an outcome when other answers are taken into account." },
      { target: ".ins .dlrow", title: "Download", text: "Every interview, or only those matching your filters, as a spreadsheet. The table below says what each column means." },
    ],
  },

  // ---------- Team ----------
  you: {
    label: "Your account tour", guide: "your-account",
    steps: [
      { target: at("you-who"), title: "Who you are", text: "Your name, how you sign in and what you can do. An admin can change what you can do." },
      { target: at("you-actions"), title: "Your sign-in", text: "Change your password (every other device you were signed in on is signed out), see the first-visit tours again, or sign out when you're done on a shared device." },
    ],
  },
  members: {
    label: "Members tour", guide: "members",
    steps: [
      { target: ACTION, title: "Add member", text: "Give a colleague their own sign-in. Studio shows a temporary password once; they choose their own when they first sign in." },
      { target: at("members-list"), title: "The team", text: "Everyone who can sign in, with what each can do. Tap someone to change that, give them a new temporary password or disable them." },
    ],
  },
  member: {
    label: "Member tour", guide: "members",
    steps: [
      { target: at("scopes"), title: "What they can do", text: "Switch each part of Studio on or off for them; it applies straight away. Parts they can't use don't show for them at all. Admins can do everything." },
      { target: at("member-manage"), title: "Manage", text: "Give a new temporary password if they forgot theirs, make them an admin or a member, or disable them to stop them signing in on every device." },
    ],
  },
  "new-member": {
    label: "Add member tour", guide: "members",
    steps: [
      { target: field("add-email"), title: "Their name and email", text: "They sign in with this email. Use their own address, not a shared one." },
      { target: field("add-role"), title: "Member or admin", text: "Members start with forms, results and enumerators, and you can change that on their page. Admins can do everything, including the team and the setup." },
      { target: ".addform > .button", title: "Add them", text: "Studio shows a temporary password once. Give it to them in person or by phone; they choose their own when they first sign in." },
    ],
  },
  enumerators: {
    label: "Enumerators tour", guide: "field-team",
    steps: [
      { target: ACTION, title: "Add enumerator", text: "Type their name and pick their forms. They get one code that works on every form they're assigned to." },
      { target: at("roster"), title: "The field team", text: "Everyone who interviews for you, with their forms. Tap someone to change their forms, make a new code, or stop them." },
      { target: at("older"), title: "Older codes", text: "Codes made before the team list, one per form. Move someone to give them one code for all their forms." },
    ],
  },
  enumerator: {
    label: "Enumerator tour", guide: "enumerator-code",
    steps: [
      { target: at("their-forms"), title: "Their forms", text: "Tick the forms they collect answers for. The same code keeps working." },
      { target: at("their-links"), title: "Links to send them", text: "Share opens the form's link and a QR code they can scan. On their phone they choose “Enumerator? Sign in with your code” and type it once." },
      { target: at("enumerator-manage"), title: "Manage", text: "Lost or shared code? Make a new one: the old one stops working. Stop ends their code on every form; answers already sent are kept." },
    ],
  },
  "new-enumerator": {
    label: "Add enumerator tour", guide: "field-team",
    steps: [
      { target: field("field-name"), title: "Their name", text: "As the team knows them. Answers they collect show this name." },
      { target: at("their-forms"), title: "Their forms", text: "Tick the forms they will collect answers for. You can change this later on their page." },
      { target: ".addform > .button", title: "Make their code", text: "Studio shows their code once, with the form links to send them. Give it in person or by phone, not in a group chat." },
    ],
  },
  privacy: {
    label: "Privacy notice tour", guide: "privacy",
    steps: [
      { target: field("pv-controller"), title: "Who is responsible", text: "Your organisation, and a contact for privacy requests below it. Forms show no notice until this is filled in." },
      { target: field("pv-keep"), title: "How long answers are kept", text: "Older answers are deleted automatically once a day." },
      { target: ".privacy .preview", title: "What respondents see", text: "The notice every form shows before the first question, in English and Kiswahili." },
      { target: ACTION, title: "Save", text: "Forms show the new notice straight away." },
    ],
  },
  data: {
    label: "Your data tour", guide: "backup",
    steps: [
      { target: at("stored"), title: "What is stored", text: "How many forms, answers and other records the database holds now." },
      { target: ".panel.backup", title: "A backup", text: "One file with every form and answer, and no passwords. Keep it somewhere private, and download one before deleting a form or shortening how long answers are kept." },
    ],
  },
  connections: {
    label: "Connections tour", guide: "connections",
    steps: [
      { target: at("checks"), title: "The checks", text: "Saving answers and forms should say Working. AI help says Not set up when the site has no AI key; everything else still works. If something needs attention, the note says what to tell the website manager." },
      { target: ACTION, title: "Check again", text: "After a fix, check again to see the new state." },
    ],
  },
  "web-settings": {
    label: "Web settings tour", guide: "website",
    steps: [
      { target: ".intro .live", title: "See the website", text: "Open the website or its contact page in a new tab. Saved changes show there within about 5 minutes." },
      { target: 'section[aria-labelledby="ws-buttons"]', title: "Buttons", text: "The words on each button and where it goes: the contact page, a part of the homepage, a web address, an email or a phone number." },
      { target: 'section[aria-labelledby="ws-contact"]', title: "Contact", text: "The contact email (shown on the contact page and in the footer) and the words on the footer's button." },
      { target: 'section[aria-labelledby="ws-social"]', title: "Social and footer links", text: "Fill in the networks you use; empty ones are hidden. Add up to four more footer links below." },
      { target: 'section[aria-labelledby="ws-form"]', title: "Contact form", text: "What the contact page's form asks and its words, or switch it off. Its own “How this works” walks through it." },
      { target: 'section[aria-labelledby="ws-preview"]', title: "How it looks", text: "A preview of the header, footer and contact page as you type." },
      { target: ACTION, title: "Save", text: "Nothing changes on the website until you save." },
    ],
  },
  "contact-form": {
    label: "Contact form tour", guide: "contact-form",
    steps: [
      { target: 'section[aria-labelledby="ws-form"] .switchrow', title: "On or off", text: "On, the contact page shows the form and the footer's button goes there. Off, it shows the contact email and social links instead." },
      { target: field("cf-heading"), title: "Its words", text: "The page's heading and introduction; the send button and thank-you message are further down." },
      { target: at("cf-questions"), title: "Questions", text: "Choose which questions show and which must be answered, and change their words. Name and email are always asked." },
      { target: at("cf-kinds"), title: "Kinds of enquiry", text: "What people choose from (up to 8). Renaming a kind keeps the enquiries already sent under it." },
      { target: field("cf-keep"), title: "Keeping “Not a fit”", text: "How long enquiries marked Not a fit are kept before they are deleted with their notes." },
      { target: ACTION, title: "Save", text: "Messages then arrive in Team › Enquiries; nobody is emailed." },
    ],
  },
  enquiries: {
    label: "Enquiries tour", guide: "enquiries",
    steps: [
      { target: at("enq-filters"), title: "Find enquiries", text: "Pick a stage or a kind, search by name or organisation, or show one owner's enquiries." },
      { target: at("enq-list"), title: "The inbox", text: "Newest first. A dot and a gold tile mean nobody has opened it yet. New messages arrive by themselves. Tap one to read it, reply and move it on." },
      { target: at("enq-more"), title: "Dashboard and download", text: "See where enquiries come from and how fast the team replies, or download them all as a spreadsheet." },
    ],
  },
  enquiry: {
    label: "Enquiry tour", guide: "enquiries",
    steps: [
      { target: at("enq-reply"), title: "Reply", text: "Write an email or call straight from here." },
      { target: ".panel.msg", title: "Their message", text: "What they wrote, with their details and where they came from below it." },
      { target: ".panel.work", title: "Where it is", text: "Move it on as you go: Contacted, In conversation, then Won or Not a fit. Give it an owner and a day to follow up; Home lists follow-ups that are overdue." },
      { target: ".panel.notes-box", title: "Notes", text: "What was said and what happens next, so the whole team knows." },
      { target: at("enq-history"), title: "History", text: "Every change, who made it and when." },
    ],
  },
  "enquiries-dashboard": {
    label: "Enquiries dashboard tour", guide: "enquiries",
    steps: [
      { target: ".dash .stats", title: "The numbers", text: "How many enquiries came in, how many are open, how many were won, how fast the team first replies, and follow-ups overdue." },
      { target: ".dash .cards", title: "Charts", text: "By stage, kind, source and month. Tap a stage or a kind to see those enquiries in the inbox." },
      { target: ".dash .spam", title: "Spam turned away", text: "How many messages the form turned away as likely spam, and why. Only the number is kept." },
    ],
  },
} satisfies Record<string, Tour>;

export type TourName = keyof typeof TOURS;

export type StartTour = (name: TourName, options?: { force?: boolean; adjust?: (steps: TourStep[]) => TourStep[] }) => boolean;

/**
 * Starts a tour on the page on screen. `force` is a "How this works" tap: it shows even if seen before, and if
 * none of its parts are on screen yet (an empty list, say) it says so and offers the guide instead.
 * `adjust` changes the steps for this person (Home's last step for the setup account).
 */
export function useTour(): StartTour {
  const router = useRouter();
  const route = useRoute();
  return (name, { force = false, adjust } = {}) => {
    const t: Tour = TOURS[name];
    const guide = t.guide;
    const more = guide ? { label: "Read the full guide", run: () => { void router.push({ name: "guide", params: { guide }, query: { from: route.fullPath } }); } } : undefined;
    const opts = { force, label: t.label, doneLabel: t.doneLabel, more };
    if (runTour(name, adjust ? adjust(t.steps) : t.steps, opts)) return true;
    if (!force) return false;
    return runTour(name, [{ title: t.label, text: "The parts this tour points at aren't on this page yet; they show once there is something here." }], opts);
  };
}
