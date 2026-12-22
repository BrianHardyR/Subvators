# Subvators Surveys: specification

Status: in use, December 2026. Studio (with Insights) and the phone form are live, written in Vue and
TypeScript, as is the server.

Subvators Surveys adds questionnaires, live results and analysis to the
Subvators website. It replaces the outside survey app used for the Bidibidi FM
and REF-FMKK impact assessments, which Subvators could not access once its
password expired.

## 1. Decisions already made

| Topic | Decision |
| --- | --- |
| Where it lives | This repository and the same Vercel project as the website. |
| Hosting plan | Vercel Hobby. Use is non-commercial: questionnaires only. |
| Who creates forms | The Subvators team. |
| Who answers | Mostly on mobile phones. Every screen is designed for a phone first. |
| Languages | English by default. Each form can add more languages. |
| Software | Open-source libraries, Vercel, Turso (database, through the Vercel Marketplace) and the Anthropic API for AI drafting. |
| Database | Turso (libSQL, an open-source SQLite fork, MIT). Connected to the Vercel project through the Vercel Marketplace. |
| AI | Claude Opus 5.5 through the Anthropic API, with a key the team creates. |
| Code | TypeScript everywhere, in strict mode. The API runs as Vercel Functions; the pages are Vue 3 apps built by Vite. Types shared by both live in `shared/`. |
| Talking to the server | TanStack Vue Query for every request, including the phone form's sending and offline sync. |
| Live updates | Pages ask `/api/changes` every few seconds while they are on screen and refresh only what changed (see section 8). |
| Layout | One section per page, as set in [STUDIO_DESIGN.md](STUDIO_DESIGN.md). |

## 2. Parts and addresses

All parts share the website's colours, fonts and design rules (`DESIGN.md`).

| Part | Address | Who uses it |
| --- | --- | --- |
| Website | `/` | Public. Plain HTML from `app/index.html`; its buttons, contact email and links come from Studio's Web settings (see below) |
| Contact page | `/contact` | Public, indexed (in `sitemap.xml`). Plain HTML from `app/contact/index.html` with the website's header, look and footer; holds the contact form (see below) |
| Form | `/s/<form-id>` | Respondents, or enumerators interviewing them |
| Studio | `/studio` | Team: create, translate, test and publish forms; manage enumerator codes |
| Insights | `/studio/insights/<form-id>` (part of Studio; old `/insights/<form-id>` links redirect) | Team: live progress, dashboard, analysis, models, exports |
| API | `/api/*` | Vercel Functions used by the parts above |

Studio and Insights need a team login. Forms are reached by link.

### The homepage and Web settings

The website's buttons (header "Partner", the two hero buttons), contact email (shown on the contact
page and in the footer, and the `email` in the page's JSON-LD), the words on the footer's button, social links (Instagram, LinkedIn, Facebook, X,
YouTube, WhatsApp, TikTok: footer links and the JSON-LD `sameAs`) and up to four more footer links
are set in Studio under Team › Website › Web settings, with the `website` scope. They are stored in
`app_settings` under `website`; the rules for each field are in `shared/web-settings.ts`
(`checkWebSettings`, used by the server and by Studio): `https://` addresses only, except `mailto:`,
`tel:`, the page's own sections (`#ledger` and the others in `SECTIONS`) and the site's own pages
(`PAGES`: `/contact`), real email addresses, and labels of at most 40 characters. A target saved as
`#contact` (where the form used to be, in the footer) is read and saved as `/contact`
(`currentTarget`); the defaults send the header button and "Partner with us" there. A button or
link that goes to `/contact` is written as `/contact?from=<slot>` (`header`, `hero-1`, `hero-2`,
`footer`, `link-1`...`link-4`) so the enquiry notes which button led to the form. The same object holds `contactForm`, the website's contact form
(see below); saving web settings without it keeps the stored one.

`/` and `/contact` are not files. `app/build.ts` moves the pages Vite built from `dist/index.html`
and `dist/contact/index.html` to `build/<out>/home.html` and `contact.html` (a file in `dist/` would
be served as it is, before any rewrite), `vercel.json` rewrites `/` to
`/api/router?__path=website/page` and `/contact` to `/api/router?__path=website/contact`, and its
`functions` entry ships both pages with the router function
(`includeFiles: build/dist/{home,contact}.html`). With `cleanUrls` and `trailingSlash: false`,
`/contact` is the one address (`/contact/` and `/contact.html` redirect to it). Vercel runs the build command
(the static build) before it bundles the functions, so the file exists when `includeFiles` is read.
The function fills the settings into the parts of the page marked `<!-- web:NAME -->` ...
`<!-- /web:NAME -->` (every value escaped; the JSON-LD rewritten with `<` escaped) and answers with
`Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=86400`, so Vercel's CDN keeps
one copy for everyone and a change shows within about 5 minutes, without a redeploy. It reads no
cookies and sets none. The marked parts of `app/index.html` are exactly what the default settings
make, so if the settings can't be read the page is served as built (cached for a minute), and it
works without JavaScript either way. The function sends the same security headers as `vercel.json`
gives `/` and `/contact` (each has its own header block, since Vercel matches headers on the address
asked for; a test keeps them equal). The local dev server does the same: files first, then the
rewrites, a rewrite to `/api/...` running the function.

### The contact form and Enquiries

The contact page, `/contact`, holds the website's own contact form (no third party: the page's
CSP stays `'self'`). It used to sit in the homepage's footer, which made the page long; the footer
is a short call to action again (heading, paragraph, the "Start a conversation" button to
`/contact?from=footer`, the contact email, footer and social links). The page is short too: name |
organisation and email | phone two to a row on wider screens (one column on phones), the kind of
enquiry as a select, a 4-line message box that grows with the text where the browser supports
`field-sizing`, and the consent box beside the send button, with visible labels and 44px targets.
The heading and intro beside it are the form's `heading` and `intro`; the contact email and social
links sit under them. With the form switched off, the page shows the email and social links
instead (and the footer's button writes an email), so links to `/contact` never break. Studio sets it under Web settings › Contact form (`contactForm`, checked by
`checkContactForm` in `shared/web-settings.ts`): on or off, heading, intro, which of name,
organisation, email, phone, kind of enquiry and message show and which are required (name and
email always), their labels, up to 8 kinds (each keeps a fixed id, so renaming one keeps earlier
enquiries under it), the consent sentence, the send button, the thank-you text, and how long
"Not a fit" enquiries are kept (3 to 36 months, default 12). The form is filled into the contact page's
`<!-- web:contact-form -->` part like the other settings, so it works without JavaScript: it
posts to `POST /api/public/contact`, which answers `303` to `/contact?sent=1` (the thank-you
text in place of the form, nothing personal on it), or shows the contact page again (not cached)
with the values kept and each problem by its question. With JavaScript (`app/site/contact.ts`) the same request is sent as JSON and the result
shows in place; the rules and messages are shared (`shared/enquiries.ts`, `checkEnquiry`).

Spam protection, all on our side:
- a hidden `website` field (honeypot): if filled, the reply looks like success and nothing is kept;
- a timestamp token signed with `SESSION_SECRET` (purpose `contact-form`) in the page: refused if
  under 3 seconds old, forged, from the future or older than 3 days (the page is cached for up to
  5 minutes and served stale for a day). `GET /api/public/contact` gives a fresh token, which the
  script fetches when someone starts typing;
- per address (`clientKey`, IPv6 by /64): 30 tries and 5 sent messages an hour; at most 200 enquiries
  a day in all;
- length limits per field (message 5,000 characters), at most 3 web addresses, and a same-origin
  `Origin` check (the router's `crossSite`); a post must also name this site in its `Origin`, or in
  its `Referer` when a browser leaves `Origin` out (browsers send one with every form post; simple
  scripts often send neither). A post without the hidden token field is refused like a bad token.

Each message turned away as a likely bot (trap filled, sent too quickly, bad or missing token, not
from the website, over a per-connection limit) is counted per day and reason in `contact_refusals`
(counts only, nothing about the sender); the Enquiries dashboard shows the last 30 days.

Each enquiry keeps where it came from: the page (`/contact`), the button that led to the form
(`via`: the words of the button the address's `?from=` names, filled in by the server), the site the
visit began from and `utm_*` values from the address (the website's script keeps the first page of
the visit's for that tab, so they survive the move from the homepage to `/contact`). Nobody is emailed: new enquiries show
in Studio only (Home card, the Enquiries list, live updates).

**Enquiries in Studio** (Team › Website › Enquiries): a list filtered by stage (New, Contacted, In
conversation, Won, Not a fit), kind, owner and name, with an unread dot; each enquiry's page has
Reply by email, Call, the details and source, stage, owner (members with `enquiries`), a follow-up
date, notes and a history of changes; and a dashboard (totals, conversion, average time to first
reply, overdue follow-ups, charts by stage, kind, source and month, using the Insights chart
views, and how many messages were turned away as spam in the last 30 days, by reason). Moving an enquiry to Contacted or In conversation the first time sets its
`first_reply_at`. Routes, each checking its scope: `GET /api/enquiries` (list), `/api/enquiries/get`
(marks it read), `/api/enquiries/dashboard` (`enquiries`); `POST /api/enquiries/update`,
`/api/enquiries/delete` and `GET /api/enquiries/export` (CSV, cells that start like a formula are
made safe) (`enquiries.manage`).

### Code layout

| Folder | What is in it |
| --- | --- |
| `api/` | The two Vercel Functions (`router.ts`, `search.ts`); route handlers in `api/_routes/`, shared server code in `api/_lib/`. `router.ts` also serves the homepage `/` (`api/_routes/website/page.ts`) and the contact page `/contact` (`api/_routes/website/contact.ts`). |
| `shared/` | Types used by both the API and the pages: the form format (`form.ts`) and each route's reply (`api/*.ts`). |
| `app/` | The pages Vite builds and `build.ts`, which builds the site into `dist/`. `app/studio/` is Studio (pages in `pages/<area>/`, the editor in `editor/`, the Insights dashboard's engine, statistics and chart parts in `insights/`, one how-to guide per file in `help/`); `app/lib/` is code every page shares (requests, queries, live updates, modals, tours, the share sheet); `app/styles/base.css` is the shared look. The public website is `app/index.html` and `app/contact/index.html` (plain HTML, so they read without scripts) with `app/site/site.ts`, `contact.ts` (the contact form, loaded by the contact page only) and `site.css`. |
| `images/`, `shared/photos.ts` | The media library (originals, never deployed) and the list of photos the site uses: the build makes each into WebP at 480, 960 and 1440 px at `/img/<id>-s.webp`, `-m`, `-l`, plus PNG logos, app icons and the link-preview image `/img/og.jpg`. `robots.txt`, `sitemap.xml`, `404.html`, `favicon.ico` and `apple-touch-icon.png` are copied as they are. Studio, `/s` and `/api` send `X-Robots-Tag: noindex`; only the website is indexed. |
| `app/s/` | The phone form (`/s/<form-id>`): its screens, the outbox that keeps interviews on the phone (`outbox.ts`), and its service worker (`sw.ts`, given its file list by `build.ts`). Its rules for one interview (what shows, what is sent) are in `shared/phone.ts`. |
| `tools/` | Checks for the public website against `DESIGN.md` and `docs/WEBSITE_CONTENT.md` (`npm run verify`). |
| `scripts/` | Local development only: the dev server (builds the site, then serves `dist/` with the API; `NO_BUILD=1` skips the build, `SV_OUT` picks another output folder), the fake AI, database migration. Never deployed. |
| `tests/` | `node --test` suites, run through tsx. |

`npm run typecheck` checks the server (`tsconfig.json`) and the Vue pages (`app/tsconfig.json`, with
vue-tsc); Vercel runs it on every deployment, so code that doesn't type-check never goes live. Relative
imports end in `.js` and resolve to the `.ts` files beside them.

## 3. Hosting and database limits

Vercel Hobby, checked against Vercel's documentation in December 2026:

| Resource (per month) | Hobby allowance | Design response |
| --- | --- | --- |
| Function calls | 1,000,000 | No concern |
| Function CPU | 4 hours | Statistics run in the browser where possible; models run on demand only |
| Function length | 5 minutes per call | AI drafting streams its reply |
| Scheduled jobs | Once a day at most | None: the retention tidy-up runs when team pages load (see Retention) |
| Logs | 1 hour | The app records its own errors in the database |
| Functions per deployment | 12 | Two functions: `api/router.ts` serves every `/api/*` address (handlers live in `api/_routes/`) and the homepage, and `api/search.ts` runs search. A test fails if this passes 12. |

Turso free plan (third-party figures; confirm in the Turso dashboard): several
gigabytes of storage, about 500 million row reads and 10 million row writes a
month. A survey of 1,000 interviews uses a few megabytes and a few thousand
writes, so the database is not the limiting factor. Going over a Vercel Hobby
limit still locks that feature for 30 days, so Insights caches results instead
of re-reading the database on every view.

Vercel Blob is no longer needed.

## 4. Form creation (Studio)

How Studio, Insights and the phone form are divided into sections and pages, and where the
how-to guides sit, is set in [STUDIO_DESIGN.md](STUDIO_DESIGN.md); every screen follows it.

**Editing comforts.** Every change in the editor is copied to the device (after half a
second, and at once when the tab is hidden), so a closed tab, a crash or a lost
connection doesn't lose work. Saving to Studio removes the copy; so does signing out.
Opening a form that has an unsaved copy asks to restore or discard it (and says if a
newer version was saved meanwhile); unsaved new forms are listed on the New form screen
to continue or discard. Leaving with unsaved changes asks first but no longer loses
them. Also: Ctrl/Cmd+S saves; Enter in an answer moves to the next one (adding one at
the end); pasting a list into an answer makes one answer per line (numbering and bullets
removed), filling empty answers first; empty answer boxes are dropped on save when two
or more answers remain; Duplicate copies a question below it. Ratings offer 0-10, 1-5,
1-7, 1-10 or any other range, with optional words for each end; scales offer common
answer sets (agreement, satisfaction, how often, quality, likelihood, importance,
ease, listening frequency). Insights shows the rating's own range; Groups (0-6 / 7-8 /
9-10) appear only for 0 to 10 ratings, Summary otherwise.

**Studio's layout (design A, chosen December 2026).** Studio works like a phone app:
- **Four tabs:** Home, Forms, Insights, and Team and settings. On phones they sit in a
  floating rounded bar at the bottom. From 900 px wide the bar becomes a floating rail
  on the right. Home is one column of full-width sections whose cards wrap in rows
  on a shared 4-column rhythm (quarter and half cards), so edges line up.
- **One design language.** Everything the team uses is part of the app: Home, the
  form list and form pages, the form editor and the Insights dashboards. They share
  the same app bar, floating tab bar, rounded cards and buttons. Only the public
  website and the form respondents fill in (`/s/…`) look different.
- **App bar.** It stays at the top while the page scrolls. On the four tabs it shows
  the Studio brand. On pages below a tab (a form, the editor, a dashboard) the brand
  is replaced by a round back button with the parent's name ("‹ Forms", "‹ Form",
  "‹ Insights"). The account button is always on the right.
- **First-visit tours** (`app/lib/tour.ts`). A short tour, one step at a time, points at
  each part of the page the first time someone sees it: Studio Home (with an "add your
  team first" step for the setup account), New form and the editor. Insights has no tour; its
  intro links the "Reading the dashboard" guide instead. Each shows
  once per browser (kept in localStorage; a private window shows it again). Team › How-to
  guides replays them. The written how-to guides are separate: see STUDIO_DESIGN.md. The phone form shows
  a one-time "How this works" card on its start screen, worded for enumerators or for
  people filling it in themselves.
- **Search in the nav bar.** The nav bar (bottom on phones, side rail on laptops) has
  Search as its fifth item on every Studio screen, so it is one tap away; "/" opens it
  too, Insights included.
- **Modals, never browser pop-ups** (`app/lib/dialog.ts`). Every
  confirm, question and error notice opens in a page-styled modal (`<dialog>`, so focus
  stays inside and Escape or a tap outside cancels). Destructive ones are burgundy and
  start on Cancel; deleting a form with answers keeps "Delete for good" disabled until
  the link name is typed. A button's spinner starts only after the person says yes. A
  test fails if `confirm(`, `prompt(` or `alert(` comes back.
- **Loading states** (Studio's `QueryState` component). Screens show grey
  placeholder shapes while they load (Home campaigns, form lists, a form's page, the
  editor, the team, enumerators, the Insights dashboard). Buttons doing a job show a
  spinner and what is happening ("Signing in…", "Saving…", "Publishing…", "Adding 300
  answers…", "Asking the AI… about 20 seconds") and ignore repeat taps. A thin gold bar
  at the top shows while any request takes longer than a moment. Switching version or
  test answers in Insights dims the dashboard until the new numbers arrive. On phones,
  checking an enumerator code shows "Checking the code…", and after an interview the
  screen follows the sending live: "Sending it now…", then "Sent", or that it will go
  when there is signal.
- **Empty states** (Studio's `EmptyState` component). A list, page or search with
  nothing to show says so with an icon in a round tile, one short line ("No forms
  yet", "No matches for “…”"), the next step in words, and buttons for it if any.
- **Plain wording.** Nothing a person sees names the hosting, database or AI vendor,
  or setting names. The sign-in page explains the first sign-in under "Setting up
  Studio for the first time?"; the break-glass account is called the "setup account".
  Technical reasons (missing settings and the like) appear only behind "Details for
  the website manager" on the Team tab, in the server logs and at `/api/health` for
  signed-in team members (anyone else only learns that the setup needs fixing).
  Ids are "link name" (forms) and "short name" (questions and answers).
- **Editor** (`#new`, `#edit/<id>`) opens inside the app, so the tab bar stays. Save,
  Test and Publish sit in a floating card just above the tab bar. Leaving with
  unsaved changes, by any route, asks first.
- **Insights** opens in the same tab, not a new one, and returns with the back button
  or the tab bar.
- **Home** (`GET /api/home`) shows:
  - recent campaigns
  - live surveys in progress: answers today, the last 7 days, and progress towards the
    sample target
  - what needs attention: unchecked AI translations, quiet enumerators, drafts to
    publish, live forms with no answers, targets reached, and team members who haven't
    set a password
  - quick tiles, and recent searches
- **Each form** has its own screen with large action buttons and its enumerator codes.
- **Search** opens as a sheet (the "/" key on a laptop). It matches forms, people and
  settings instantly on the device. It also asks `/api/search` for matches by meaning
  in forms, questions, written answers and the analysis:
  - **Its own function**, `api/search.ts`, because the model runtime is large. It
    runs two open-source models inside the function, so no outside service sees the
    text: embeddings from paraphrase-multilingual-MiniLM-L12-v2 (384 numbers per text)
    and a cross-encoder reranker, bge-reranker-base. Both are 8-bit and downloaded
    from Hugging Face into `/tmp` on a cold start (about 410 MB, a few seconds) at
    pinned revisions. `vercel.json` trims the runtime to about 80 MB.
  - **Index:** the `search_index` table keeps each text with its embedding (libSQL
    `F32_BLOB(384)`). Each search first brings it up to date (at most once a minute,
    up to 800 new or changed texts at a time; identical texts are embedded once) and
    drops texts whose form or answer is gone.
  - **Question numbers:** questions and their written answers carry the question's
    number as Insights shows it (Q1 is the first question of the latest version).
    "Q7", "Q 7", "question 7", "qn 7" and "question no. 7" are all read as Q7, and a
    number matches only as a whole word (Q1 is not Q12). A number typed is a lookup,
    not a ranking: only what has it is shown, the question before its answers, and
    other words typed (a form's name) put the best match first. The sheet asks the
    server from two characters, so "Q7" is looked up.
  - **Opening a result:** a question or answer opens its card in Insights
    (`/studio/insights/<form>/questions#q-<id>`). A question opens the answers its form
    has (real, else test), so its card is there; with no answers yet it opens the form.
    Answers and the analysis open the answers they come from. One helper
    (`app/lib/scroll-to.ts`, called by the router for any link with `#`) waits for the
    card to be drawn, scrolls it under the sticky bars, checks again once charts above
    have settled, and flashes it. It works whether the page is new, already open, or the
    same result is tapped again; Back returns to where the person was. Checked on phone
    (390 px) and desktop (1280 px), from Home, Questions and Analysis.
  - **Finding:** three orderings, combined by Reciprocal Rank Fusion (Cormack, Clarke
    and Buettcher, SIGIR 2009; each list adds 1 / (60 + place)):
    1. meaning: the 50 nearest texts, listed if at least loosely close (cosine >= 0.2);
    2. words: texts holding at least half of what the words typed weigh. Each word
       weighs by how rare it is (BM25's inverse document frequency), full in the text
       and half in its place, so words found nearly everywhere ("the", "radio", a
       form's name) can't carry a weak match up;
    3. the reranker, which reads the query beside the 40 best of the first two lists
       fused, listing those it is fairly sure of (>= -1).
    A result is kept if every word typed starts a word in it, or it is close in
    meaning (cosine >= 0.35), or the reranker is fairly sure and it is loosely close.
    The thresholds were measured on the real models: on short texts the reranker
    alone rated unrelated questions as high as genuine matches. The ranking was
    checked against the previous one with the real models on the sample form
    (questions, number lookups and sentences): number lookups and sentences such as
    "how do people listen to the radio" improved, the rest kept their top results.
    Non-answers ("N/A", "none", "don't know"...) are never indexed, since the
    reranker scored them as matches for almost anything. Identical answers fold into
    one result ("+N more like this"). Test answers are marked.
  - **The analysis** (`api/_lib/search-analysis.ts`, the "Analysis" scope): "What's
    related" findings (up to 40 per form, as the sentence their card shows, with
    "Q5 × Q6 · Association" as their place), saved models (name, what they predict from
    what, and the lines that stand out) and AI themes (name and description). The server
    runs the dashboard's own code (`app/studio/insights`) on the view a form opens with:
    real answers (test answers when it has only those, marked), the newest version with
    answers, no filters. So a finding seen with filters on can differ. The data comes from
    the same loader as the dashboard (`api/_lib/insights-data.ts`). Nothing about
    enumerators is indexed (findings and model lines that involve the enumerator are left
    out), nor theme examples. A finding opens Analysis at its card, a model runs on the
    Models tab (`?view=models&model=<name>`), a theme opens its question's card. Q
    numbers find these too: "Q5" lists Q5, then its themes, findings and models, then
    its answers. Only people with the results scope get them.
  - **While it works:** the line under the field shows a spinner with "Searching by
    meaning" ("Starting search" after 4 seconds, while the models load on a cold
    start) and grey placeholder rows hold the results' place; then the count. Nothing
    found shows the empty state, with "Search everything" when a scope is picked.
  - **Order on screen:** things on the device that match every word typed (a person,
    "Add a team member") come first, then what the server found. Things that match
    only some of the words ("form" in "New form") show only when nothing else did.
  - **Privacy:** team sign-in only. Only consented written answers ("text" questions
    and "Other, please specify") are indexed, never choices, locations, names or
    enumerators.
  - **Limits:** the embedding model matches English and major languages well, but
    barely links Swahili to English (and likely other smaller languages). Word matches
    still work in any language.


1. **Start** from a Word or PDF document, pasted text, or a short description.
2. **AI drafts the form** (Claude Opus 5.5, structured output that must match
   the form format in section 8):
   - each question with its type and options
   - follow-up questions shown only when they apply
   - "Other, please specify" where needed
   - one-tap blocks for consent and standard respondent details: gender, age
     band, location, refugee or host status, interview language
3. **AI review comments**, which the team resolves or ignores. For example: a
   question with no answer scale (REF-FMKK Q15), or one that asks two things at
   once. They work like comments in a shared document: each one is one or two
   short sentences (about 25 words at most) tied to one question, or to the
   form as a whole. On a laptop they sit in a margin beside that question; on a
   phone the question shows a one-line strip that opens them. Long comments
   are cut to three lines with "More". Each can be resolved (and reopened);
   "Resolve all" and "Show resolved" are in a bar above the form. Comments
   follow a question when its id is renamed. They last for the editing session
   and are not saved with the form.
4. **Edit on screen.** Questions appear as respondents will see them. Tap to
   change wording or options, allow several answers, set "only show if",
   reorder or delete. "Add a question about…" drafts a new one with AI.
5. **Languages.** English is the default. Adding a language lets AI draft every
   text in it. Each translated text is marked "needs check" until a team member
   confirms it. A form cannot be published with unchecked translations unless
   the team overrides it.
6. **Mode**, chosen per form:
   - **Interviewer-led:** enumerators sign in with a code issued in Studio.
   - **Self-completion:** anyone with the link answers on their own phone. Repeat
     answers from the same phone are flagged, not blocked.
   - **Both:** anyone with the link answers on their own phone, and enumerators tap
     "Enumerator? Sign in with your code" once to interview people on theirs. Each answer
     records who filled it in. (Stored as mode `interviewer` with `forms.self_link = 1`, since
     the forms table only allows the first two modes and migrations only add.)
   - **Where answers were given:** every form asks the phone for its location once the person
     has agreed to take part (after "Yes" to consent, or when the interview starts on a form
     without a consent question; rounded to about 100 m on the server). If that isn't allowed, the
     server records the country, region and town that Vercel's network reports for the
     connection (`x-vercel-ip-*` headers; never the address itself). Each answer records which
     it was (`geo_source`: device or network). Network towns can be wrong: mobile networks
     often route through a big city, and answers saved offline are placed where they were sent.
7. **Sample targets.** Enter population, margin of error and confidence, and
   optionally a split by group (for example gender). The app uses the formula
   from Lucy's sample-size report:
   `n = Z² × p(1 − p) / e²`, adjusted `n / (1 + (n − 1) / N)`, with p = 0.5.
8. **Tracked links** (forms that respondents fill in). The form page's Links panel makes a
   link per place the form is shared (`/s/<form>?l=<code>`, a 5-character code; names are
   unique per form). Each shows how many phones opened it and how many answers came through
   it; the main link is counted the same way. A phone remembers the last link it was opened
   from, so answers saved offline still count for it; it reports its first open of each link
   once (`POST /api/public/open`), and the server only adds one to a number. A stopped link
   still opens the form, but its new answers count under the main link. Enumerators'
   interviews are counted by code, not by link. API: `/api/forms/links` (team).
9. **Test** the form on a phone. Test answers are kept apart from real data.
   **Enumerators** are a team list (Team tab, `/api/enumerators`): each person has one code that works on
   every form they're assigned to (`enumerator_people`; their rows in `enumerators` are the assignments, so
   answers keep their names). Assign, remove from one form, withdraw from all, rename or give a new code
   (the old one stops working). The form page assigns people from the list or adds someone new. Codes made
   before the list are form-only and keep working until moved onto it ("Move to the team list" gives one
   new code and brings every older code of the same name). **Sharing:** team members get their own link per
   form ("Shared by <name>", `POST /api/forms/links {mine}`), and enumerators on forms for both show theirs
   on their phone ("Let someone answer on their own phone", `POST /api/public/share-link`), kept on the
   phone for offline use. Every share opens a sheet with a QR code (qrcode-generator 1.4.4, MIT, `app/lib/share.ts`),
   Share, Copy link and Save QR image (PNG with the form's title); the Links panel has a QR button per link.
10. **Publish.** Once answers exist, any edit creates a new version. Answers
   always record the version they came from, so results never mix two
   wordings of a question.

**How it is built (step 3).** Studio's editor calls three team-only endpoints:
`/api/ai/draft` (description, pasted questionnaire or PDF up to 3 MB),
`/api/ai/question` ("Add a question about…") and `/api/ai/translate`. Each asks
Claude Opus 5.5 for JSON matching a fixed schema (structured outputs, adaptive
thinking, server-side refusal fallback), then the server tidies ids and runs the
same checks as a hand-made form. `needsCheck` lists AI-translated languages not
yet confirmed by a team member; each one is a publishing warning. The team
shares a cap of 100 AI requests a day, and no one person may use more than half of it
(50); sign-in is checked before a request's body is read. Token counts are written to the app log.
For local work, `FAKE_AI=1 npm run dev` gives the AI buttons canned replies.

## 5. Answering a form (phone first)

- One question per screen, large tap targets, progress bar, back button.
- Language picker on the first screen; enumerators can switch mid-interview.
- Consent first. "No" ends the form and records only that consent was
  declined, with what counting refusals needs: the form and version, when it
  arrived, the test flag, the language, and who asked (the enumerator, or the
  tracked link a respondent came through). No answers, no location of any kind
  (phone or network) and no interview times. The phone only asks for its
  location after "Yes", and never sends one with a refusal.
- Screening questions can end a form early (Bidibidi: "Do you listen?").
  Early finishes are kept and marked incomplete.
- **Works without signal.** The form is cached on the phone and answers are
  saved there until they can be sent. A counter shows how many are waiting.
- Interviewer-led phones should send at least daily. iPhones can clear stored
  data from a web app that goes unused, and the app warns when interviews are
  waiting.
- Answers are stored as option codes, not text. Translated forms therefore
  combine into one set of results.

## 6. Insights: live progress and dashboard

**Live progress, during fieldwork**
- interviews received, complete and incomplete
- progress against each sample target (for example women 366 of 366)
- per-enumerator counts and last send time
- map of where answers were given (phone locations, rounded)
- **Where answers came from** (forms respondents fill in): a Link card (each tracked link,
  the main link, and enumerators by code), Filled in by (respondent or enumerator, forms for
  both) and Sent from (the network's town). They filter like any other chart, and the
  spreadsheet download has link, filled_by, location_from, country, region and town columns.

**Dashboard: click to filter**
- One filter list is the only source of truth (`app/studio/insights/filters.ts`); every chart is a
  plain Vue view of it (`app/studio/insights/views/`), so bars, columns, pie, stacked, groups,
  table and map all filter the same way. Answers picked on one chart widen the selection (OR),
  filters on different charts narrow it (AND); each chart's own counts leave out its own filter.
  Every answer is a button that toggles; picked answers are highlighted and others greyed, and
  answer order stays fixed while filtering. This is crossfilter's rule ("a grouping intersects
  the crossfilter's current filters, except for the associated dimension's filter"), so every
  figure is exact, but a filtered chart describes a different group from the rest; each chart's
  base line says which (`Scope.vue`). A chart holding a filter is outlined in the pills'
  burgundy, and under its base one line, led by a funnel-with-arrow icon, says "Filters the other
  charts", then "· for" the other filters that apply to it (two named, then "+n"). Like the kinds on the
  Analysis cards, the label is a glossary term: hover, focus or tap shows what it means. Every other chart's line, led by a plain
  funnel, says "Matching your filter / both filters / all n filters".
- One chart per question, generated from the form definition.
- Clicking any answer filters every chart. Filters show with a live count ("101 of 920
  respondents") as one pill per question, in one row under the count and buttons that
  scrolls sideways (faded at the edge it continues past). The latest filter comes first: a
  newly picked answer slides its pill in at the left and scrolls the row back to show it;
  removing an answer leaves the pill where it is; reloads keep the order. Each pill shows the
  question (shortened) and its chosen answers. Neighbouring rating numbers show
  as a range ("0–6", "0–2, 4–6"); other answers as up to two names and "+n". The pill's
  ✕ clears the question. A pill with several answers opens a popover on hover, tap or
  Enter, with the full question and one chip per answer to remove it alone (placed on the
  page itself so the scrolling row can't clip it, and closed if the row or page scrolls); it stays
  open while answers are removed, stays inside the screen (opening upwards above the
  phone's bottom bar), and closes on Escape or a tap elsewhere. The map area filter is a
  single pill; an AI theme chart's filter is a pill like any question's.
- Several-answer questions are handled correctly; their percentages are stated
  as "of respondents" and may add up to more than 100%.
- Every chart states its base: the respondents matching the other filters.
- Open answers appear as a filtered list of quotes. "Other, please specify"
  answers are grouped, by hand or with AI suggestions.
- Breakdown toggle: show a chart split by gender, age band or location.
- Map that filters with the charts: Leaflet with circle markers at the rounded
  locations, redrawn on each filter change; points outside a drawn area are greyed.

**How it is built (step 4).** `/studio/insights/<form-id>` (team only) loads
`/api/insights/data`: the form, its versions and the consenting interviews
(refusals are counted, never sent). Defaults to the newest version with answers;
"all versions together" matches questions by id. The page controls sit on one row, even on a phone: a
Live / Test switch, a version menu and a colours menu. Several-answer bases count
each respondent once. Bars are the share of the base (who answered that
question and match the other filters) on a fixed 0-100% scale, so a bar's length is
its %. Each chart has one switch that changes the view in place and keeps its
filter; the choice is remembered per question on that device. Views offered where
they suit the question: Bars and Table always; Pie and Stacked (one bar adding to
100%) only where answers make a whole - one-answer questions with 2 to 8 answers,
never "select all that apply"; Groups for 0-10 scores (0-6, 7-8, 9-10, plus high %
minus low %, tappable to filter); Summary for numbers (box plot, median, middle half,
average, lowest, highest); Running total for interviews per day. Colours follow the
answer, not its rank; ordered answers (scales, age) use one hue light to dark. A
"Colours" menu offers presets - Subvators (default, brand colours), Bright, Ocean,
Colour-blind safe - each checked for colour-blind separation and lightness on white,
saved on that device; every colour is also named with its % beside it. **Checked counts:**
`tests/insights-filters.test.ts` applies hundreds of random filter changes across every chart
type and compares every chart's base and counts with a slow independent recount. Cards keep the same layers - heading and base, then a
controls row (view switch, clear this filter), then the figure, then extras (codes,
"Other" answers, what AI themes mean) - always below the figure, side by side when there is
room, so a chart never changes width when a breakdown appears. No divider lines
between layers; spacing separates them. Breakdowns follow every filter except the
question's own (the same respondents as its chart) and say how many respondents
match; if a filter leaves one group of the breakdown, it says there is nothing to
compare instead of showing a one-column table and a meaningless test. **AI themes** are saved once generated (per form, question, version and
test/real) and come back on reload until someone chooses Regenerate. A grouping puts each
answer in one theme at most, so it is read like a one-answer question
(`app/studio/insights/themes.ts`). The question keeps one card: a grouped written question's
card becomes its themes chart, with its answers under it (a picked theme shows that theme's
answers); "Other" themes are drawn inside their question's card, under its "Other" answers.
Follow-up questions ("If yes, explain…") stay cards of their own. Theme charts count the people
who wrote an answer, with "Not in a theme" last in grey (answers the AI left out and answers
sent after grouping). A written
question's themes have Bars, Pie and Stacked (up to 8 groups) and Table; "Other" themes show as bars; tapping a theme filters every chart;
"Break down by" splits it like any question, with a chi-square test that leaves out people
in no theme; themes can themselves be the breakdown, and appear in What's related and
Models; downloads get a `<question>_theme` column after the answer. Beside the chart, each
theme's description and examples, the AI's note and Regenerate. A filter on a theme stays
through reloads while a theme of that name is still there. The table's answers are buttons, so filtering
also works from the keyboard. The dashboard has five sections, each with its own address
(see STUDIO_DESIGN.md): Progress (counts, targets, enumerators), "The collection"
(interviews per day, map, enumerators, links, finished or stopped early, language) in a
mixed-size grid, "Questions" (one full-width card per question in the order asked, with
breakdowns and extras below the chart and a jump menu), Analysis and Download (the CSV with
what each column means). On a phone the dashboard opens on a list of the sections; on wider
screens they are tabs. The filters, the version and the Live / Test switch carry across
sections and survive live updates. The map redraws with the
filters; dragging across it draws a box that filters to that area ("Move map"
switches the drag back to panning). Sample targets are
stored per form (`form_settings`) and use the formula above. "Download shown
answers" gives a CSV of the filtered respondents. Studio's "Add 300 made-up test
answers" fills a form with test answers to try all this before fieldwork; test
answers never appear in real results. A form holds at most 3,000 made-up test answers:
a request that would pass that adds only what fits, and once full they must be cleared first. Open-answer grouping with AI and the
breakdown toggle move to step 5 with the crosstabs.

## 7. Analysis and models

**How it is built (step 5).** Everything runs in the browser on the answers Insights has
already loaded, so it is instant and follows the dashboard's filters. There is no extra
server function.
- **Statistics library:** `app/studio/insights/stats.ts` holds the statistics:
  - chi-square with Cramér's V
  - Spearman's rho
  - Kruskal–Wallis with epsilon-squared
  - Benjamini–Hochberg
  - logistic regression (fitted by iteratively reweighted least squares)
  - linear regression

  Its results are checked against scipy 1.18 and statsmodels 0.15 in
  `tests/surveys-stats.test.ts`, using reference numbers from those libraries kept in
  `tests/fixtures/stats-reference.json`. It replaces the planned Python function: there
  is no cold start, it doesn't count towards the function limit, and the numbers match.
- **Break down by** (filter bar): every chart gets a crosstab by the chosen question,
  language or enumerator. For several-answer questions the cells are column
  percentages. For scores and numbers it shows averages and medians. Each crosstab ends
  with a verdict line: significant or not with stars and a plain reading, the finding
  sentence when significant, then effect size label and measure, test and p and warns when
  groups are small.
- **What's related** tab:
  - Every pair of questions is tested. The test depends on the pair: chi-square for two
    unordered choices, Spearman for ordered answers and numbers, Kruskal–Wallis for a
    number against an unordered choice.
  - p-values are adjusted with the Benjamini–Hochberg correction and shown as q-values.
    Only significant associations (q < 0.05) with an effect size of at least weak are listed.
  - Standard analysis terms are used throughout (positive / negative correlation,
    association, difference between groups, effect size, Spearman's ρ, Cramér's V, ε²,
    q, n, significance stars, standardized residual, association matrix). Each is a
    dotted-underlined term with a short definition shown on hover, keyboard focus or
    tap, in one shared bubble kept inside the screen. The same terms are used in the
    Charts-tab verdict lines and the Models table (coefficient or odds ratio with 95%
    confidence interval, p with stars).
  - Each card: its kind (positive correlation, negative correlation, association,
    difference between groups); a finding sentence as the title; the pair "A × B"; the
    largest standardized residual (chi-square); significance stars with a plain reading;
    effect size on its scale; then test · measure · q · respondents under a hairline; and
    a "See the crosstab" button.
  - Nothing is written per form. The finding sentence comes from fixed templates filled
    with the test's own numbers and the questions' and answers' labels, each answer named
    with its question: chi-square uses the cell with the largest standardized residual
    ("Respondents who answered X to “A” were about twice as likely as average to answer Y
    to “B” (29% vs 15% overall)"; the ratio is rounded to the nearest half, below 1.25 it
    says "more likely than average"); Kruskal–Wallis names the highest and lowest group
    means (two groups: "higher mean … than"); Spearman says higher answers to A go with
    higher or lower answers to B.
  - Plain readings are fixed per level: *** very unlikely to be chance, ** unlikely to be
    chance, * probably not chance, none could be chance.
  - Effect-size labels (negligible, weak, moderate, strong) use Cohen's cut-offs:
    Spearman's ρ 0.1 / 0.3 / 0.5; ε² 0.01 / 0.06 / 0.14; Cramér's V 0.1 / 0.3 / 0.5 divided
    by √k, where k is the table's smaller side minus one (two groups 0.1 / 0.3 / 0.5,
    three 0.07 / 0.21 / 0.35, five or more 0.05 / 0.15 / 0.25). The rules live in
    `SVStats.effectCuts`, `effectLabel`, `stars` and `gloss` (app/studio/insights/stats.ts, unit
    tested); labels, gauges and matrix shading all read them.
  - The values are editable per form, the same way definitions are shown: tapping a term
    with values (Cramér's V, Spearman's ρ, ε², Significance, p, q, the minimum
    respondents in the intro) opens its bubble with the definition, one box per value,
    the default, Save, Reset to default and Cancel. Saved for the whole team in
    `form_settings.analysis` (`POST /api/insights/analysis`, `analysis: null` resets;
    returned by `insights/data`). Editable: the three significance levels (the first is
    the significance threshold used everywhere, including the related list, verdicts and
    models), weak / moderate / strong cut-offs for Cramér's V (two-group values, still
    divided by √k), Spearman's ρ and ε², and the minimum respondents per test (default
    20). The server checks the values (levels fall, between 0 and 0.2; cut-offs rise,
    between 0 and 1; minimum a whole number 10 to 1000). Definitions are written from the
    current values, and a term whose values were changed for the form gets a small gold
    dot. New forms start on the defaults.
  - The associations themselves are shown, not the answers again (those are on the
    Charts tab). Association matrix: one cell per pair of questions, darker for a larger
    effect size; one colour each for positive correlation, negative correlation and
    association / group difference; blank when not significant. Tapping a cell goes to
    its card. Each card has an effect-size scale (none, weak, moderate, strong) with a
    marker at the measured value; correlations get a two-sided scale (strong negative /
    0 / strong positive). Each measure's own cut-offs sit at the same places on the
    scale, so cards compare. Significance stars: * q < 0.05, ** q < 0.01, *** q < 0.001.
  - A rating whose range changed between versions is left out of breakdowns, "What's
    related" and models when all versions are shown together (its card says why; a saved
    model using it explains instead of running); pick one version to analyse it.
- **Models** tab:
  - Choose an outcome. For a choice question, tick which answers count as "yes" and get
    logistic regression with odds ratios. For a score or number, get linear regression.
  - Choose the questions to look at together. Categories use the most common answer as
    the reference group.
  - Warnings: fewer than 10 outcomes per predictor, answers given by fewer than 10
    people, near-perfect prediction (separation), and duplicate predictors.
  - Models are saved per form (`form_settings.models`, `POST /api/insights/models`).
  - "Explain in plain words" sends only the results table to Claude (`POST /api/ai/explain`).
- **AI themes** (`POST /api/ai/themes`):
  - Written answers and "Other, please specify" answers can be grouped into themes. The
    server reads the latest 400 itself.
  - Claude returns the answer numbers in each theme, and these are mapped back to
    interviews, so a grouping is a chart, filter, breakdown and test like any question
    (see Insights above).
  - Respondents' words are untrusted data: each answer is sent inside its own
    `<answer i="n">` tag within `<answers>`, with any `<` or `>` they typed replaced so an
    answer can't close its tag, and the system prompt says the answers are to be grouped,
    never followed. Theme names (80 characters), descriptions (300) and the note (600) are
    clipped. The model explanation's results table is sent the same way, inside `<results>`.
  - Replies are cached in `ai_cache`, so asking again costs nothing.
- **Made-up test answers** carry a hidden trait, so the analysis tabs have patterns to
  find before fieldwork.

**Planned but not built yet**
- Ordinal logistic regression for ordered scales. For now, choose which answers count
  as "yes".
- Outcomes taken from one answer of a several-answers question.
- Weighting to known population shares (for example Bidibidi's gender split of 34%
  women against 39% interviewed).

Results are worded as associations, never causes ("Correlation does not imply causation" is stated on the tab). The sample is quota-based, so
p-values are approximate.

## 8. Data

**Form definition** (stored per published version):

```json
{
  "id": "ref-fmkk-2026",
  "version": 3,
  "mode": "interviewer",
  "languages": ["en", "sw"],
  "languageNames": { "sw": "Kiswahili" },
  "needsCheck": ["sw"],
  "title": { "en": "REF-FMKK listener survey", "sw": "..." },
  "targets": { "by": "gender", "groups": { "female": 366, "male": 698 } },
  "questions": [
    { "id": "q1", "type": "one", "required": true,
      "text": { "en": "How often do you listen to REF-FMKK?" },
      "options": [ { "id": "daily", "label": { "en": "Daily" } } ] },
    { "id": "q2", "type": "many", "other": true, "text": { "en": "..." }, "options": [] },
    { "id": "q6b", "type": "many", "showIf": { "q6": "yes" }, "text": { "en": "..." }, "options": [] }
  ]
}
```

Question types: `one`, `many`, `text`, `number`, `scale` (labelled points),
`score` (a rating: whole numbers from `min` to `max`, 0 to 10 when unset; at most 21
numbers, ends 0 to 100; optional translated `lowLabel`/`highLabel` for the two ends),
`consent`, `location`. A role (`gender`, `age`, `place`,
`status`) marks the questions that drive targets and breakdowns. A form can also make any
other question a respondent detail of its own (its role is the question's short name);
the editor's "Standard respondent detail" list is the four built-ins plus those.

**Data layer:** all data goes through TanStack Query. Studio uses TanStack Vue Query
(`app/lib/query.ts`, requests through `app/lib/api.ts`): reads are keyed by area, live updates
refresh the areas that changed (`app/lib/live.ts`), and every change marks the cache out of date,
so the screens on show fetch again. The phone form uses the same library (`app/s/outbox.ts`): the
form is a query and each finished interview a mutation, one at a time, paused with no signal and
retried through network trouble. The whole cache is written to IndexedDB after each change, and an
interview counts as saved only once that write is done. Reopening the form restores the cache and
carries on sending. The database, key and mutation names are the ones the earlier phone app used,
so interviews already waiting on a phone when it updates are sent as they are; interviews saved by
the app before TanStack are moved across on first open. A service worker (`/s/sw.js`) keeps the
page and its files on the phone, so the form opens without signal once it has been opened with signal.
Insights is a Studio page, so it reads through the same queries and refreshes with the same live updates.

**Publishing settings (the form page's Publishing section):** publish a version, discard a draft
version, set a closing date and time, close now, reopen, and delete.
- *Closing:* a closed form's link says the survey has closed and enumerator codes stop signing in.
  The server's reply names nothing about the form (no title or mode), so a phone shows the title
  only if it opened the form before.
  Interviews *started* before the close are still accepted whenever phones send them, so offline work
  and an interview under way at the deadline aren't lost. Publishing a new version keeps a closed
  form closed; reopening is a deliberate step (and clears any closing date).
- *Closing on a date:* the form counts as closed from that time, worked out on every request, so no
  background job is needed. Phones are told the time when they open the form and stop starting
  interviews after it, even with no signal. A phone told a form has closed remembers that offline.
- *Deleting:* a form without real answers can be deleted by any team member. A form with real answers
  is deleted only by an admin, only once it is closed, with its link name typed to confirm. Its
  answers, versions, codes, search entries and AI summaries all go.

**Phone safeguards (field use):** the phone saves a form for offline use the moment it first
opens, so an enumerator who never reloads can still reopen it with no signal. Number answers are
checked against their limits before "Next". If sending is refused for a reason waiting won't fix
(a withdrawn code, an answer the server rejects), the phone says so and keeps the interviews; it
never shows "Sent" for refused answers. A half-finished interview on a phone survives a new
version: it is sent as incomplete against the version it was started on. Self-completed forms
allow 300 answers an hour per connection, since mobile networks share one address across many phones.

**Answer record:**

```json
{
  "uid": "made on the phone, prevents double counting",
  "form": "ref-fmkk-2026", "version": 3, "lang": "en",
  "started": "...", "finished": "...", "complete": true, "consent": true,
  "enumerator": "code id or null", "lat": 3.384, "lng": 31.392,
  "answers": { "q1": "daily", "q2": ["radio", "phone"], "q2_other": "car radio" }
}
```

**Storage:** the Turso database, reachable only from Vercel Functions using
`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`, which the Vercel integration sets.
Tables:

| Table | Holds |
| --- | --- |
| `forms` | One row per form: id, title, mode, status, `self_link` (forms for both), opens of the main link |
| `share_links` | Tracked links per form: code, name, active, opens; a link with a `sharer` (a team member or an enumerator) is that person's own "Shared by" link |
| `form_versions` | Every saved version of a form's definition (JSON), draft or published |
| `enumerator_people` | The field team: one row per enumerator, with one hashed code for all their forms (and its keyed lookup id, `code_id`), active or stopped |
| `enumerators` | Which forms each enumerator is assigned to (older rows without a person keep their own per-form code and its `code_id`) |
| `responses` | One row per interview: the answer record above, plus received time, a test flag, the tracked link, who filled it in (`filled_by`), and where it was sent from (`geo_source`, `country`, `region`, `city`) |
| `team_users` | Team members: name, role, what they can do (`scopes`, a JSON list; empty means the member defaults), password hash, must-change-password flag |
| `login_attempts` | Recent failed sign-ins, used to slow down password guessing |
| `app_log` | Errors and notable events, since Vercel keeps logs for one hour only |
| `app_settings` | Organisation-wide settings as JSON by key: `privacy` (the notice and retention period), `retention-run` (when deletion last ran and how many answers and "Not a fit" enquiries it removed) and `website` (Web settings, see section 2) |
| `enquiries` | Messages from the website's contact form (migration 17): name, organisation, email, phone, kind, message, consent time, where it came from (page, `via`, referrer, `utm_*`), stage and when it was set, owner, follow-up date, first reply and read times |
| `enquiry_notes` | Notes and recorded changes per enquiry (`kind` note or event), with who and when |
| `contact_refusals` | How many contact form messages were turned away as likely spam, per day and reason (migration 18); counts only, kept 180 days |
| `app_changes` | A counter per area that database triggers raise on every change: `responses:<form>`, `forms`, `enumerators`, `links:<form>`, `team`, `settings`, `themes:<form>`, `enquiries` |

**Live updates:** `GET /api/changes` (anyone signed in: they are only numbers) returns every area's counter. Pages ask for it
every 8 seconds while they are on screen, and refresh only the queries of areas whose counter
moved, so new answers, links and enumerators appear without a reload. The counters are kept by
triggers (migrations 12, 13 and 17; a main-link open counts under `links:<form>`), so no route can forget to raise them, and reading them is one small
table, which keeps Turso's row reads low. Polling is used instead of a held-open connection
because Vercel Hobby functions are billed and cut off by run time.

Database changes are applied by numbered migrations kept in the repository.
The data can be exported as a single SQLite file and moved to any libSQL or
SQLite host.

**Privacy:**
- no names or phone numbers unless a form explicitly asks
- locations rounded to about 100 m, and only when the phone allows it; otherwise only the
  network's country, region and town. The privacy notice says so.
- the team can delete any answer, and a whole form's data
- exports are CSV, generated on request, never public
- data is stored in the EU: the Turso database is in Ireland (`aws-eu-west-1`) and the
  Vercel functions run in Dublin (`dub1`, pinned in `vercel.json`); `/api/health` shows both
  to signed-in team members
- **Privacy notice (configurable).** Admins set it once for the whole organisation on the Team
  tab (`/api/team/privacy`, migration 9): who is responsible for the answers (the data
  controller), a contact for privacy requests, how long answers are kept, and optional extra
  text. Controller and contact are required together; until both are set, forms show no notice
  and Studio says so. Every form's first screen then shows a one-line notice with the full text a
  tap away, written by `shared/privacy-notice.ts` from those settings in the form's language
  (English and Kiswahili; other languages use English): who is responsible, that answers are
  used only for this survey and stored in the EU (Ireland), how long they are kept, how to ask
  to see, correct or delete them, and the extra text. Studio previews exactly what respondents see.
- **Retention.** "Keep answers for" is one of 6 months to 10 years, or "until the team deletes
  them" (the default: nothing is deleted). Answers older than the period, real and test, are
  deleted with their search entries and the affected forms' AI theme groupings. Deletion runs
  when team pages load (Home, Insights data), at most once every 20 hours, so no cron job is
  needed; saving the setting runs it at once. Saving a period that would delete answers is
  refused until the admin confirms the exact number (shown in a dialog that suggests a backup
  first); a stale number is refused again. Studio shows when deletion last ran and what it removed.
- **Enquiries** are partner contacts, kept apart from survey answers: they are not in search or
  Insights, and only members with `enquiries` see them. "Not a fit" enquiries are deleted with their
  notes once they have been in that stage longer than the period set on the contact form (default
  12 months), by the same once-every-20-hours run. The admin backup includes enquiries and notes.

- **Deployment guard.** The Turso integration gives each deployment a new database, so
  production only accepts the live one: `LIVE_DATABASE_ID` in `api/_lib/db.ts` (or
  `SUBVATORS_DATABASE_ID`), unless `SUBVATORS_DATABASE_URL`/`TOKEN` pin a database by
  hand. Vercel's build step (`npm run vercel-build` → `api/_lib/deploy-guard.ts`) fails a
  production deployment whose database is different, empty or has no team accounts, so
  it never goes live; requests are refused the same way as a second line of defence.
  Previews are not checked.
- **Updates never remove data.** Forms and answers live in the Turso database, not in the
  deployment, so a new deployment starts with the same data. Migrations only add tables
  and columns (a test refuses any that drop or delete). The one exception is the search
  index, which holds only copies and refills itself: migration 19 made it again to hold
  the analysis. `/api/health` shows the team a short
  fingerprint of the database address (`databaseId`) and the date it was first set up
  (`since`), so two deployments can be compared. Admins see the counts of forms and
  answers on the Team tab ("Your data") and can download a full backup as JSON
  (`/api/team/backup?download=1`; no password or code hashes). On phones, saved forms
  sit in their own cache that app updates never delete.

## 9. Logins and keys

- **Team:** team members are stored in the database with scrypt password
  hashes (N=2^17, r=8, p=1; older hashes are upgraded at the next sign-in).
  Passwords need 12 to 256 characters and can't be the most common ones.
  Sessions are signed cookies (`SESSION_SECRET`), last 14 days and are
  re-checked on every request, so a disabled person, a changed password or
  signing out ends them at once on every device.
- **Sign-in limits:** failed attempts in 15 minutes are limited per address and
  account (8), per account from anywhere (20) and per address (40). The two
  per-address limits are checked before the password; the per-account limit only
  after it, so wrong guesses sent from elsewhere can't lock someone out of their
  own account (past it, wrong passwords get "too many attempts"). Wrong guesses
  of the current password when changing it are limited too (8). Addresses are
  kept only as a keyed hash, and an IPv6 address counts by its /64 network (one
  phone or home usually holds a whole /64); IPv4 addresses count whole. The email
  typed is kept in the limits as a keyed hash too, and a failed sign-in for an email
  with no account is logged as that hash, never as typed.
- **Break-glass admin:** no terminal is needed to set up access. Set
  `BREAKGLASS_PASSWORD` (16 or more characters) in Vercel, then sign in at
  `/studio` with the name `breakglass`. A new password is forced at once and
  only its hash is stored; the Vercel value then stops working. Changing the
  Vercel value later recovers access the same way.
- **Adding people:** admins add team members in `/studio`. Each gets a
  temporary password, shown once, that must be changed at first sign-in and
  stops working after 7 days.
  Admins can reset passwords, disable people and change roles; the last
  active admin cannot be removed.
- **What each person can do (scopes):** one list in `shared/scopes.ts`, used
  by the server and by Studio. Each scope has an id, a label and one line
  saying what it covers:

  | Scope | Label | Covers |
  | --- | --- | --- |
  | `forms` | Forms | Make, edit, publish and close forms; links; test answers and draft previews; assigning enumerators to forms; AI drafting, questions and translation |
  | `results` | Results | Insights (data, targets, models, analysis), downloads, AI themes and explanations; searching written answers |
  | `enumerators` | Enumerators | Team › Enumerators: adding, editing and removing enumerators and their codes (also needed, with `forms`, to add someone new from a form's Assign page, since that makes a code) |
  | `website` | Website | Team › Web settings: the public website's buttons, contact email, social and footer links |
  | `enquiries` | Enquiries | Seeing website enquiries |
  | `enquiries.manage` | Work on enquiries | Stage, owner, notes, delete and export enquiries; includes `enquiries` |
  | `team` | Team and setup | Members and their scopes, the privacy notice, backups, deleting a form with real answers |

  **Admins have every scope, always.** A member has the scopes stored for
  them in `team_users.scopes` (migration 16); nothing stored (`NULL`) means
  the member defaults, `forms`, `results` and `enumerators`, which is what
  every member could do before scopes, so nobody's access changed. The role
  column stays: `team` is never given to a member, it comes only with the
  admin role, so there is still exactly one way to be an admin (Make admin on
  their page). Admins set the other scopes on a member's page (What they can
  do, one switch each) through `POST /api/team/update {action: "scopes",
  scopes}`; unknown ids and `team` are refused, an admin's scopes can't be
  set, and `enquiries.manage` adds `enquiries`. The change applies at the
  member's next request (sessions are re-read every time), and their open
  Studio picks it up through live updates.

  Every team route names its scope with `requireUser(request, client,
  { scope })` (a list means any one of them). The forms list (`GET
  /api/forms`) serves both Forms and Insights, so it takes `forms` or
  `results`; `/api/search` takes either and searches written answers only
  with `results`. Home, `/api/changes`, `/api/auth/me` and `/api/ai/status`
  are for anyone signed in, but Home leaves out what a member can't see:
  recent forms and reminders about forms need `forms`, live surveys and
  their counts need `forms` or `results`, and the reminder about members'
  passwords needs `team`. `/api/auth/me` (and the sign-in reply) give the
  person's effective scopes. Missing a scope answers 403 with what it is.
  In Studio, pages carry their scope in the route (`meta.scope`), and what
  a person can't use isn't shown: no Forms tab without `forms`, no Insights
  tab without `results`, only the Team sections they can open, and no
  buttons for actions they can't take. Opening such a page's address shows
  "You don't have access to this" in its place.
- **Enumerators:** a code per person per form, issued and withdrawn in Studio.
  Wrong codes are limited per address (10 in 15 minutes) and per form (60). The
  form limit is far above a field team's own slips; if wrong codes from elsewhere
  reach it, only new sign-ins on that form wait (phones already signed in keep
  sending). Each code is stored with a keyed lookup id (`code_id`, an HMAC with a
  key from `SESSION_SECRET`, migration 14) beside its scrypt hash, so sign-in finds
  the one matching row and checks only that with scrypt. Codes without a current
  id (made before migration 14, or under an earlier `SESSION_SECRET`) are tried
  one by one as before and get their id at their next sign-in.
  Phones get a signed token; tokens and session cookies are signed for
  different purposes, so one can't stand in for the other.
- **Browser protections:** Studio, Insights and the phone form send a strict
  Content-Security-Policy (scripts, styles and fonts only from this site; map
  tiles from OpenStreetMap), refuse to be framed, and limit device features
  (location only for the phone form). Changes (POST requests) sent from another
  site's page are refused. Libraries and fonts are served from this site, so
  no outside service sees respondents or the team.
- **Anthropic API key:** created by Subvators in the Claude Console and stored
  only as the Vercel environment variable `ANTHROPIC_API_KEY`. Used only by
  server functions. Set a monthly spend limit in the Console.
  - Estimated cost: about $0.20 to $0.30 to draft a full form from a document,
    and a few cents for each translation pass, added question or results
    explanation. These are estimates, to be measured during testing.

## 10. Open-source parts

| Part | Licence | Use |
| --- | --- | --- |
| Vue 3.5.46 | MIT | The pages |
| Vite 8.4.0, @vitejs/plugin-vue 6.0.11 | MIT | Builds the pages |
| TypeScript 6.0.3, vue-tsc 3.3.14, tsx 4.23.15 | Apache-2.0 / MIT | Type checking; running TypeScript locally and in tests |
| @tanstack/vue-query 5.108.4 | MIT | The one data layer for the Vue pages |
| qrcode-generator 1.4.4 | MIT | QR codes for form links (bundled from npm) |
| Leaflet 1.9.4 | BSD-2-Clause | Map |
| scipy, statsmodels (development only) | BSD | Reference numbers that `app/studio/insights/stats.ts` is tested against |
| @libsql/client 0.18 | MIT | Database client |
| @anthropic-ai/sdk 1.20 | Apache-2.0 | AI drafting |
| @huggingface/transformers 4.3.2 (with onnxruntime-node) | Apache-2.0 / MIT | Runs the search models in the function |
| paraphrase-multilingual-MiniLM-L12-v2 (Xenova 8-bit build) | Apache-2.0 | Search embeddings |
| bge-reranker-base (Xenova 8-bit build) | MIT | Search reranking |
| Besley, Figtree | SIL Open Font License | Brand fonts, served from the site so forms work offline |

Libraries are npm packages at exact versions, bundled into the site by Vite (Leaflet loads only
with the Insights dashboard; the charts are the app's own Vue views); fonts are in `fonts/`. So the
site never depends on another site at run time.

## 11. Build order

1. **Foundation:** API layout, database migrations, team login, health check.
2. **Forms:** form format, phone form with offline saving, languages, consent
   and screening, sending.
3. **Studio:** create, edit, AI drafting and translation, testing, publishing,
   enumerator codes, sample targets.
4. **Insights:** live progress, click-to-filter dashboard, map, exports.
5. **Analysis (done):** breakdowns, "What's related", models (logistic and
   linear) and AI themes and explanations, all in the browser except the AI calls.
6. **Pilot:** rebuild the REF-FMKK questionnaire and test it on real phones
   without signal, before any fieldwork.

Each step is tested on phone and desktop widths before the next begins. The
public website's content stays unchanged throughout; only its Web settings
(buttons, contact email and links) are changed from Studio.

## 12. Still open

- Phones used by enumerators: Android, iPhone or a mix.
- Which outcomes Lucy most wants to explain in models (Q8 impact and Q15
  recommendation are the likely first).
- Whether to request the raw Bidibidi and Kakuma data from the previous
  developer, so the new dashboard can be checked against the published report.
- Kiswahili wording of the privacy notice, to be checked by a speaker.
- Whether some forms need their own retention period rather than the organisation-wide one.
- AI themes are processed by Anthropic in the US: keep under a DPA and standard contractual
  clauses, move to an EU-hosted model, or turn themes off for sensitive forms.
- Map tiles come from OpenStreetMap; they could be proxied through Dublin.
