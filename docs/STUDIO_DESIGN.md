# Subvators Surveys: design policy and page map

This is the single policy for how Studio, Insights and the phone form are laid out. Every
screen follows it; the page map below is the complete list of pages. When a feature is
added, it goes into an existing section or gets a section of its own here first.

## 1. Policy

1. **One implementation.** Each thing has one page and one piece of code. When code moves
   (for example to Vue), the old version is deleted in the same change. No second copy of a
   screen, a route or a helper is kept "for now".
2. **Sections, not piles.** An area (Forms, Insights, Team) opens on a short list of
   sections. Each section is its own page with its own address, so it can be linked,
   bookmarked and opened with the back button. A section never shows another section's
   tools underneath it.
3. **One job per page.** Lists open items; items open their own page. Adding something
   (a member, an enumerator, a link) opens its own page or sheet, not a form at the bottom
   of a list.
4. **Lists show what matters at a glance.** Each row: name, one line of status, and a
   chevron. Actions on an item live on the item's page, except one obvious quick action
   per row at most (for example Share on a link).
5. **Scopes decide what is shown.** Each person has scopes (`shared/scopes.ts`: forms,
   results, enumerators, website, enquiries, enquiries.manage, team; admins have all of
   them, members start with forms, results and enumerators). Tabs, sections and buttons
   a person can't use are not shown: no Forms tab without `forms`, no Insights tab
   without `results`, only the Team sections they can open (everyone sees You,
   Connections and Help), no Delete for a form with answers unless they are an admin.
   Each page names its scope in its route (`meta.scope`); opening a page's address
   without it shows "You don't have access to this", saying what the page is part of and
   who can switch it on. Nothing is shown greyed out without saying why.
6. **How-to guides live where the job is.** Every section page starts with one plain
   sentence saying what it is for, and a "How this works" link that opens that section's
   guide. All guides are also listed together under Team › Help. Guides are written once
   (one file per guide) and shown in both places. The step-by-step tour is kept only for
   a person's first visit to Home and to the form editor, and can be replayed from Help.
7. **Same parts everywhere.** Page header (back, title, one main action), section list,
   item list, item page, switch row for a setting that is on or off, sheet for short
   confirmations, and the same busy, empty and error states. New screens use these parts; they don't invent their own.
8. **Live by default.** Lists and counts update by themselves while the page is open
   (answers, links, enumerators, members), so nothing needs a reload button.
9. **Phone first.** Every page works at 375px wide with one column; wider screens may
   show the section list beside the open section, but the addresses are the same.

## 2. Page map

Addresses are the Studio app's routes, under `/studio` (so Insights is `/studio/insights/...`).
`:form` is a form id, `:id` an item id.

### Home `/`
Recent forms, forms in progress, needs attention, recent searches. Search opens from here
and from the tab bar. Everyone signed in sees Home, but each part follows their scopes:
recent forms and reminders need `forms`, forms in progress `forms` or `results`, the
shortcuts only offer what they can open, and search finds written answers only with
`results`. With `enquiries`, an Enquiries card shows how many website messages are new and
any follow-ups that are due or overdue (each opens the enquiry).

### Forms `/forms`
Every page here needs the `forms` scope.
- `/forms` — all forms (filter: live, drafts, closed), **New form** as the main action.
- `/forms/new` — start a form (blank, from a sample, or drafted by AI).
- `/forms/:form` — the form's page: status line and its sections:
  | Section | Address | What is on it |
  |---|---|---|
  | Overview | `/forms/:form` | Status, answer counts, Test on this phone, Open live form, Share |
  | Edit form | `/forms/:form/edit` | The editor: details (including who answers), questions, languages, problems to check |
  | Publishing | `/forms/:form/publishing` | Publish a version, discard a draft, close now or on a date, reopen, delete |
  | Links | `/forms/:form/links` | Tracked links with opens and answers; **New link** |
  | Link | `/forms/:form/links/:link` | QR, copy, share, rename, stop/restart, its numbers |
  | Enumerators | `/forms/:form/enumerators` | Who is assigned; **Assign** from the team list or add someone new |
  | Test answers | `/forms/:form/test` | Add made-up answers, see them in Insights, remove them |
  | Insights | link to `/insights/:form` | Opens the form's dashboard |
  Links shows only when respondents can answer on their own phones; Enumerators only when
  enumerators collect answers. Insights shows only with the `results` scope, and adding
  someone new on Assign only with `enumerators` (it makes a code).

### Insights `/insights`
Every page here needs the `results` scope.
- `/insights` — forms with answers, live counts.
- `/insights/:form` — the dashboard, with its sections as tabs on wide screens and a list
  on phones:
  | Section | Address |
  |---|---|
  | Progress | `/insights/:form` (fieldwork progress, targets, enumerators) |
  | The collection | `/insights/:form/collection` (when, where, who, links, places) |
  | Questions | `/insights/:form/questions` |
  | Analysis | `/insights/:form/analysis` (models, comparisons, themes) |
  | Download | `/insights/:form/download` (CSV and what each column means) |
  Filters chosen in one section (chart selections, map area, AI theme), the version and the
  Live / Test switch (`?test=1`, `?version=`) stay on while moving between them and through
  live updates. Analysis has two views, What's related and Models (`?view=models`).
  The old `/insights/<form-id>` page is gone; Vercel redirects it (and `/insights`) here,
  keeping the query string. Code: pages in `app/studio/pages/insights/`, the engine
  (`filters.ts`, the one filter list, and `engine.ts`, which counts every chart from it), the chart views in `views/`, statistics, CSV and chart parts in
  `app/studio/insights/`.

### Team `/team`
| Section | Address | Scope | What is on it |
|---|---|---|---|
| You | `/team/you` | everyone | Name, email, what you can do, change password, sign out |
| Members | `/team/members` | `team` (admins) | Team list with what each can do; **Add member** |
| Member | `/team/members/new`, `/team/members/:email` | `team` (admins) | Name, role, what they can do (a switch per scope; admins: Everything), temporary password, remove |
| Enumerators | `/team/enumerators` | `enumerators` | Field team list with forms per person; **Add enumerator**; older form-only codes |
| Enumerator | `/team/enumerators/new`, `/team/enumerators/:id` | `enumerators` | Name, forms assigned, new code, share link, stop/restart |
| Privacy notice | `/team/privacy` | `team` (admins) | Controller, contact, retention, preview |
| Web settings (under Website) | `/team/website` | `website` | The public website's buttons (each can go to the contact page, a section, a web address, an email or a phone number), contact email, the footer button's words, social links and footer links, the contact form on the contact page `/contact` (on/off, which questions show and are required, their labels, the kinds of enquiry, heading, intro, consent, send and thank-you text, how long "Not a fit" enquiries are kept), a preview of the header, footer and contact page, View the website and View the contact page; changes show within about 5 minutes |
| Enquiries (under Website) | `/team/enquiries` | `enquiries` | Messages from the website's contact form: filter by stage, kind, owner and name; unread dot; **Download all (CSV)** with `enquiries.manage` |
| Enquiry | `/team/enquiries/:id` | `enquiries` | Reply by email or call, the message, details and where it came from; stage, owner, follow-up date, notes and delete with `enquiries.manage`; history of changes. Opening it marks it read |
| Enquiries dashboard | `/team/enquiries/dashboard` | `enquiries` | Totals, conversion, average time to first reply, overdue follow-ups; charts by stage, kind, source and month (the Insights chart views); spam turned away in the last 30 days, by reason |
| Connections | `/team/connections` | everyone | Database, AI help, search status |
| Your data | `/team/data` | `team` (admins) | Backup download, database warning |
| Help | `/team/help`, `/team/help/:guide` | everyone | Every how-to guide; replay the tours |

The Team page groups its sections: You; People (Members, Enumerators); Website (Web settings
with `website`, Enquiries with `enquiries`; the group shows with either); Setup (Privacy notice, Connections, Your data);
Support (Help).

`team` comes only with the admin role, so there is one way to be an admin; the other
scopes are switched on or off per member on their page.

### Phone form `/s/:form`
A flow, not sections: privacy notice → (enumerator sign-in when needed) → questions →
sent. A signed-in enumerator's start screen has: Let someone answer on their own phone (QR),
Answers waiting to send (with Send now), and Sign out this phone. Its guides (for enumerators and respondents) are on the
screens they belong to. It works offline after the first visit with signal: interviews
wait on the phone and send themselves, and the start screen shows how many are waiting.

## 3. How-to guides

Guides are short (a title, when you'd use it, 3-6 steps). One file per guide in
`app/studio/help/`; the section page links to it and Team › Help lists them all.

| Guide | Shown on |
|---|---|
| Making your first form | Forms, New form |
| Writing good questions | Edit form |
| Publishing and closing a survey | Publishing |
| Respondents, enumerators or both | Edit form (details) |
| Tracking where a form is shared | Links |
| Running a field team | Team › Enumerators, form › Enumerators |
| Giving an enumerator their code | Enumerator page |
| Adding team members | Team › Members |
| Reading the dashboard | Insights |
| Testing a form with made-up answers | Test answers |
| What respondents are told (privacy) | Privacy notice |
| Changing the website's buttons and links | Web settings |
| Setting up the website's contact form | Web settings |
| Working on enquiries from the website | Enquiries, Enquiry, Enquiries dashboard |
| Keeping a backup | Your data |
| First-time setup (breakglass) | Sign-in screen |
