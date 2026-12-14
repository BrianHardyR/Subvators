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
4. **Lists show what matters at a glance.** Each row (`ListRow`): an icon, name, one line of
   status, and a chevron. The icon sits in the same 40px soft rounded tile everywhere (`.ic`)
   and is decorative (`aria-hidden`; the row's name is what screen readers say). Each kind of
   thing keeps one icon across Studio (rows, Home, search): a form shows who answers it
   (sheet: self-completed; people: interviewer-led or both), Enumerators a phone, Members
   people, You a person, Web settings a globe, Enquiries a letter, Privacy notice a shield,
   Connections a plug, Your data a database, Help a question mark, a guide a book, Links a
   chain, Insights a chart. The tile is tinted to say something at a glance: forest for
   live (a live form, a form with answers, an active link), gold for not yet looked at (an
   unread enquiry), red for late or destructive. Setting rows (`SwitchRow`) have no icon:
   the switch is the thing to look at. Actions on an item live on the item's page, except
   one obvious quick action per row at most (for example Share on a link).
5. **Scopes decide what is shown.** Each person has scopes (`shared/scopes.ts`: forms,
   results, enumerators, website, enquiries, enquiries.manage, team; admins have all of
   them, members start with forms, results and enumerators). Tabs, sections and buttons
   a person can't use are not shown: no Forms tab without `forms`, no Insights tab
   without `results`, only the Team sections they can open (everyone sees You,
   Connections and Help), no Delete for a form with answers unless they are an admin.
   Each page names its scope in its route (`meta.scope`); opening a page's address
   without it shows "You don't have access to this", saying what the page is part of and
   who can switch it on. Nothing is shown greyed out without saying why.
6. **Help lives where the job is, and never moves you away from it.** Every section page
   starts with one plain sentence saying what it is for, and a "How this works" link
   (`HowLink`, in `PageIntro`) that starts that page's tour in place: a card that points at
   the page's real parts one at a time (a gold ring), with Back, Next and Done. The page
   stays as it was underneath (no overlay, it still scrolls, typed text is untouched), and
   closing the tour (Done, Skip, Esc) puts the scroll position and focus back. Tapping the
   page ends the tour and does what was tapped. Steps whose part isn't on screen (hidden by
   scope, an empty list, another section) are skipped. Focus stays in the card while it is
   open; its buttons are at least 44px; it doesn't animate with reduced motion. Tours are
   defined once per page in `app/studio/help/tours.ts`, pointing at `data-tour` marks in
   the page. The written guides (one file per guide) are all listed under Team › Help for
   reading in one place, and a tour's last step offers "Read the full guide", which opens
   it with a way back to the page. Home, New form and the editor also start their tour by
   themselves on a person's first visit (once per browser); Help and You can replay those.
7. **Same parts everywhere.** Page header (back, title, one main action), section list,
   item list, item page, switch row for a setting that is on or off, sheet for short
   confirmations, and the same busy, empty and error states. New screens use these parts; they don't invent their own.
8. **Live by default.** Lists and counts update by themselves while the page is open
   (answers, links, enumerators, members), so nothing needs a reload button.
9. **Phone first.** Every page works at 375px wide with one column; wider screens may
   show the section list beside the open section, but the addresses are the same.
   Studio and the phone form can be added to the Home Screen (each has a manifest with
   `display: standalone`). Pages use `viewport-fit=cover` and stay inside the screen's
   safe areas with `env(safe-area-inset-*)`: a paper strip covers the status bar, the
   sticky bars sit below it, and paper fades in behind the floating tab bar down to the
   screen edge, so content never shows under the home indicator or the browser toolbar.
   The iOS status bar style is `default` (dark text on the light paper).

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
  | Analysis | `/insights/:form/analysis` (models, comparisons) |
  | Download | `/insights/:form/download` (CSV and what each column means) |
  Filters chosen in one section (chart selections, AI theme charts included, and the map area), the version and the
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
| Help | `/team/help`, `/team/help/:guide` | everyone | Every how-to guide to read in one place (a guide opened from a tour has a way back to that page, `?from=`); replay the first-visit tours |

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

## 3. Tours and how-to guides

Each "How this works" starts a tour of its page (`app/studio/help/tours.ts`); its last step
offers the written guide. Guides are short (a title, when you'd use it, 3-9 steps), one file
per guide in `app/studio/help/`, all listed under Team › Help.

| Page | Tour | Guide offered |
|---|---|---|
| Home | `home` (first visit only; replay from Help or You) | none |
| Forms | `forms` | Making your first form |
| New form | `new-form` (also on first visit) | Making your first form |
| Form page | `form` | Making your first form |
| Edit form | `editor` (also on first visit) | Writing questions and answers |
| New form, Edit form › Who fills it in ("How who answers works") | `who-answers` | Who fills in a form |
| Publishing | `publishing` | Publishing, closing and deleting a form |
| Links, Link, New link | `links`, `link`, `new-link` | Tracked links |
| form › Enumerators, Assign | `form-enumerators`, `assign` | Running a field team |
| Test answers | `test-answers` | Trying Insights with test answers |
| Insights | `insights` | Reading the dashboard |
| Dashboard (every section; steps follow the section on screen) | `dashboard` | Reading the dashboard |
| Team › You | `you` | Your account and signing out |
| Members, Member (scopes), Add member | `members`, `member`, `new-member` | Adding team members |
| Enumerators, Add enumerator | `enumerators`, `new-enumerator` | Running a field team |
| Enumerator | `enumerator` | Giving an enumerator their code |
| Privacy notice | `privacy` | What respondents are told |
| Your data | `data` | Keeping a backup |
| Connections | `connections` | Checking Studio's connections |
| Web settings | `web-settings` | Changing the website's buttons and links |
| Web settings › Contact form | `contact-form` | Setting up the website's contact form |
| Enquiries, Enquiry, Enquiries dashboard | `enquiries`, `enquiry`, `enquiries-dashboard` | Working on enquiries from the website |

Guides with no page tour, read under Help: Setting up Studio for the first time (breakglass)
and Seeing the tours again.

## 4. Spacing

One scale, defined once at the top of `app/styles/base.css`, on a 4px rhythm: `--space-1` 4,
`--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 24, `--space-6` 40 (DESIGN.md's 4, 8,
16, 24, 40, plus 12 for tight stacks inside cards). Pages use the names, not numbers:

| Name | Phone | 900px and wider | Used for |
|---|---|---|---|
| `--gutter` | 16 | 40 | The page's side inset. The page title and every card's edge sit on it. |
| `--card-pad` | 16 | 24 | Every card's inset, the same on all four sides: panels, list cards, add forms, Insights chart and question cards, Home's cards and tiles, dialogs, the share sheet, the tour card, the search panel on wide screens (on phones search fills the screen with the gutter as its inset). |
| `--row-pad-x` / `--row-pad-y` | 16 / 12 | 24 / 12 | Rows in a list card (`ListRow`, `SwitchRow`, check rows, static rows) and rows on their own (`.row-card`). `--row-pad-x` is `--card-pad`, so a row's icon or text lines up with the content of the card above it. |
| `--stack` | 12 | 12 | Between blocks inside a card, and between a section's heading and its cards. |
| `--card-gap` | 16 | 16 | Between cards, side by side or one under another. |
| `--section-gap` | 24 | 24 | Between the app bar, the page intro and each section of a page. |

Rules: a card's first and last child add no margin of their own, so the inset is exactly
`--card-pad`. Nothing has a different inset on one side unless the reason is written next to
it: the page's bottom inset clears the floating tab bar, its right inset on wide screens clears
the tab rail, the Home recent-forms strip bleeds to the screen edge so cards swipe in from it,
a numbered list's left inset holds its numbers, and an Insights dashboard's headed blocks (a big
heading over a rule) get two section gaps above them. Smaller in-component gaps (inside a row, a
field, a chart) use the scale's steps. Touch targets stay at least 44px. The phone form
(`app/s`) has its own stylesheet; the share sheet it shares with Studio falls back to its own
values there.
