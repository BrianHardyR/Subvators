// The public website's settings: its buttons, contact email, social links, footer links and contact form.
// Changed in Studio under Team › Website › Web settings (the "website" scope), stored in app_settings under
// "website", and filled into the homepage and the contact page by the function that serves "/" and
// "/contact" (api/_lib/website.ts).
//
// DEFAULT_WEB_SETTINGS is exactly what app/index.html says, so the page reads the same before anything is
// saved and whenever the settings can't be read (a test checks the two match). checkWebSettings is the one
// set of rules: the server refuses what it refuses, and Studio shows the same messages beside each field.

/** A button: its words and where it goes (#section, a page of the site such as /contact, https:// address, mailto: or tel:). */
export type WebButton = { label: string; target: string };
/** A footer link: its words and where it goes (same kinds of address as a button). */
export type WebLink = { label: string; url: string };

export const SOCIALS = [
  { id: "instagram", label: "Instagram", example: "https://www.instagram.com/yourname/" },
  { id: "linkedin", label: "LinkedIn", example: "https://www.linkedin.com/company/yourname/" },
  { id: "facebook", label: "Facebook", example: "https://www.facebook.com/yourname" },
  { id: "x", label: "X", example: "https://x.com/yourname" },
  { id: "youtube", label: "YouTube", example: "https://www.youtube.com/@yourname" },
  { id: "whatsapp", label: "WhatsApp", example: "https://wa.me/254700000000" },
  { id: "tiktok", label: "TikTok", example: "https://www.tiktok.com/@yourname" },
] as const;
export type SocialId = (typeof SOCIALS)[number]["id"];

/** The sections of the homepage a button can jump to (their ids in app/index.html). */
export const SECTIONS = [
  { id: "home", label: "Top of the page" },
  { id: "field", label: "About us" },
  { id: "ledger", label: "Partners" },
  { id: "evidence", label: "Evidence" },
  { id: "founder", label: "Founder" },
  { id: "advisory", label: "Advisory" },
] as const;

export const CONTACT_PAGE = "/contact";
/**
 * The website's other pages a button can go to. /contact (app/contact/index.html) holds the contact form,
 * or the contact email and social links when the form is off, so a link to it never breaks.
 */
export const PAGES = [
  { path: CONTACT_PAGE, label: "The contact page" },
] as const;

/**
 * Where a stored target goes now. The contact form used to sit in the homepage's footer (#contact); it has
 * its own page, so buttons and links saved as "#contact" go to /contact (read and saved that way).
 */
export const currentTarget = (v: string): string => (v === "#contact" ? CONTACT_PAGE : v);

export type WebSettings = {
  /** The button at the right of the header ("Partner"). */
  headerButton: WebButton;
  /** The first page's two buttons. */
  heroPrimary: WebButton;
  heroSecondary: WebButton;
  /** Shown on the contact page and in the footer; the footer's button writes to it when the form is off; the email in the page's search-engine details. */
  contactEmail: string;
  /** The words on the footer's button: it goes to the contact page (/contact) when the form is on, else writes an email. */
  contactButtonLabel: string;
  /** A web address per network; empty means it isn't shown. Shown in the footer and as the page's sameAs. */
  social: Record<SocialId, string>;
  /** Up to MAX_FOOTER_LINKS more links in the footer, shown before the social links. */
  footerLinks: WebLink[];
  /** The contact form on the contact page (/contact): what it asks, its words, and whether it shows. Enquiries sent with it go to Studio › Team › Enquiries. */
  contactForm: ContactFormSettings;
};

/** The questions the contact form can ask, in the order they show. Name and email are always asked. */
export const CONTACT_FIELDS = [
  { id: "name", what: "Name", fixed: true },
  { id: "organisation", what: "Organisation", fixed: false },
  { id: "email", what: "Email", fixed: true },
  { id: "phone", what: "Phone", fixed: false },
  { id: "type", what: "What it is about", fixed: false },
  { id: "message", what: "Message", fixed: false },
] as const;
export type ContactFieldId = (typeof CONTACT_FIELDS)[number]["id"];
/** One question on the form: its words, whether it shows, and whether it must be answered (only when shown). */
export type ContactField = { label: string; shown: boolean; required: boolean };
/** A kind of enquiry. The id is kept when the label is renamed, so enquiries already sent keep their kind. */
export type EnquiryType = { id: string; label: string };

export type ContactFormSettings = {
  /** Off: the contact page shows the contact email and social links instead, and the footer's button writes an email. */
  enabled: boolean;
  heading: string;
  intro: string;
  fields: Record<ContactFieldId, ContactField>;
  /** The kinds of enquiry offered (when the "type" question shows), 1 to MAX_TYPES. */
  types: EnquiryType[];
  /** The words beside the box people must tick to send. */
  consent: string;
  submitLabel: string;
  /** Shown in place of the form once a message is sent. */
  thanks: string;
  /** Enquiries marked "Not a fit" are deleted this many months after they were marked; null keeps them. */
  keepNotAFitMonths: number | null;
};

export const MAX_TYPES = 8;
export const MAX_HEADING = 80;
export const MAX_TEXT = 300;
export const MAX_CONSENT = 200;
/** How long "Not a fit" enquiries can be kept, in months (or null: until someone deletes them). */
export const KEEP_CHOICES = [3, 6, 12, 18, 24, 36] as const;
const TYPE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What the form is when nothing is saved: on, with these words. All plain ASCII (app/index.html is ASCII). */
export const DEFAULT_CONTACT_FORM: ContactFormSettings = {
  enabled: true,
  heading: "Send us a message",
  intro: "Tell us who you are and what you have in mind. The Subvators Hub team reads every message.",
  fields: {
    name: { label: "Your name", shown: true, required: true },
    organisation: { label: "Organisation", shown: true, required: false },
    email: { label: "Email", shown: true, required: true },
    phone: { label: "Phone", shown: true, required: false },
    type: { label: "What is it about?", shown: true, required: true },
    message: { label: "Message", shown: true, required: true },
  },
  types: [
    { id: "partner", label: "Partner" },
    { id: "donor", label: "Donor/Funder" },
    { id: "research", label: "Research/University" },
    { id: "media", label: "Media" },
    { id: "other", label: "Other" },
  ],
  consent: "Subvators Hub may contact me about this enquiry.",
  submitLabel: "Send message",
  thanks: "Thank you. Your message has reached the Subvators Hub team and we will be in touch soon.",
  keepNotAFitMonths: 12,
};

/** A new kind's id, made from its label (and kept from then on, whatever the label becomes). */
export function typeIdFor(label: string, taken: readonly string[]): string {
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "type";
  let id = base, n = 2;
  while (taken.includes(id)) id = `${base}-${n++}`;
  return id;
}

export const MAX_LABEL = 40;
export const MAX_URL = 500;
export const MAX_EMAIL = 254;
export const MAX_FOOTER_LINKS = 4;

export const DEFAULT_WEB_SETTINGS: WebSettings = {
  headerButton: { label: "Partner", target: CONTACT_PAGE },
  heroPrimary: { label: "See partners", target: "#ledger" },
  heroSecondary: { label: "Partner with us", target: CONTACT_PAGE },
  contactEmail: "hello@subvatorshub.org",
  contactButtonLabel: "Start a conversation",
  social: { instagram: "https://www.instagram.com/subvators_hub3/", linkedin: "", facebook: "", x: "", youtube: "", whatsapp: "", tiktok: "" },
  footerLinks: [{ label: "subvators.org", url: "https://subvators.org/" }],
  contactForm: DEFAULT_CONTACT_FORM,
};

/** A problem with one field: `field` is its path, e.g. "heroPrimary.target" or "footerLinks.1.label". */
export type WebProblem = { field: string; message: string };
export type WebCheck = { ok: true; settings: WebSettings } | { ok: false; problems: WebProblem[] };

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const TEL = /^\+?[0-9][0-9-]{2,19}$/;
const UNSAFE = /[\s\u0000-\u001f\u007f<>"'`\\]/;

/** Whether a string is an email address the site can show and link to with mailto:. */
export const isEmail = (v: string): boolean => v.length <= MAX_EMAIL && EMAIL.test(v);

/** Problem with a web address (https only), or null when it is fine. */
export function httpsProblem(v: string): string | null {
  if (v.length > MAX_URL) return `Use at most ${MAX_URL} characters.`;
  if (UNSAFE.test(v)) return "A web address can't contain spaces, quotes or angle brackets.";
  let url: URL;
  try { url = new URL(v); } catch { return "Enter a full web address starting with https://"; }
  if (url.protocol !== "https:") return "Use a secure web address starting with https://";
  if (!url.hostname.includes(".") || url.username || url.password) return "Enter a full web address, like https://example.org/";
  return null;
}

/** Problem with where a button or link goes, or null: a section (#ledger), a page (/contact), https://, mailto: or tel:. */
export function targetProblem(v: string): string | null {
  if (!v) return "Say where it goes.";
  if (v.startsWith("/") && !v.startsWith("//")) return PAGES.some((p) => p.path === v) ? null : `There's no page called ${v.slice(0, 40)} on the website.`;
  if (v.startsWith("#")) return SECTIONS.some((s) => "#" + s.id === v) ? null : `There's no section called ${v.slice(0, 40)} on the page.`;
  if (/^mailto:/i.test(v)) return isEmail(v.slice(7)) ? null : "Enter one email address, like hello@example.org";
  if (/^tel:/i.test(v)) return TEL.test(v.slice(4)) ? null : "Enter a phone number with only digits, like +254700000000";
  return httpsProblem(v);
}

// Text as shown: spaces collapsed, ends trimmed.
const tidy = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
const tidyAddress = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function labelProblem(v: string, what: string, max = MAX_LABEL): string | null {
  if (!v) return `Give the ${what} some words.`;
  if (/[\u0000-\u001f\u007f]/.test(v)) return "Use plain text.";
  return v.length > max ? `Use at most ${max} characters.` : null;
}

/**
 * Checks the contact form's settings (field paths start with "contactForm."). Missing parts take their
 * default, so older saved settings keep working. Name and email always show and are always required.
 */
function checkContactForm(input: unknown, note: (field: string, message: string | null) => void): ContactFormSettings {
  const D = DEFAULT_CONTACT_FORM;
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const text = (key: "heading" | "intro" | "consent" | "submitLabel" | "thanks", what: string, max: number, optional = false): string => {
    const v = key in raw ? tidy(raw[key]) : D[key];
    if (!(optional && !v)) note(`contactForm.${key}`, labelProblem(v, what, max));
    return v;
  };
  const enabled = "enabled" in raw ? raw.enabled !== false : D.enabled;
  const heading = text("heading", "heading", MAX_HEADING);
  const intro = text("intro", "introduction", MAX_TEXT, true);
  const consent = text("consent", "consent box", MAX_CONSENT);
  const submitLabel = text("submitLabel", "send button", MAX_LABEL);
  const thanks = text("thanks", "thank-you message", MAX_TEXT);

  const givenFields = raw.fields && typeof raw.fields === "object" && !Array.isArray(raw.fields) ? (raw.fields as Record<string, unknown>) : {};
  const fields = Object.fromEntries(CONTACT_FIELDS.map((f) => {
    const g = givenFields[f.id] && typeof givenFields[f.id] === "object" ? (givenFields[f.id] as Record<string, unknown>) : null;
    const label = g && "label" in g ? tidy(g.label) : D.fields[f.id].label;
    note(`contactForm.fields.${f.id}.label`, labelProblem(label, "question", MAX_LABEL));
    const shown = f.fixed ? true : g && "shown" in g ? g.shown === true : D.fields[f.id].shown;
    const required = f.fixed ? true : shown && (g && "required" in g ? g.required === true : D.fields[f.id].required);
    return [f.id, { label, shown, required }];
  })) as Record<ContactFieldId, ContactField>;

  const givenTypes = "types" in raw ? raw.types : D.types;
  const types: EnquiryType[] = [];
  if (!Array.isArray(givenTypes)) note("contactForm.types", "Send the kinds of enquiry as a list.");
  else {
    if (givenTypes.length > MAX_TYPES) note("contactForm.types", `Use at most ${MAX_TYPES} kinds of enquiry.`);
    if (!givenTypes.length && fields.type.shown) note("contactForm.types", "Add at least one kind of enquiry, or hide the question.");
    givenTypes.slice(0, MAX_TYPES).forEach((v, i) => {
      const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
      const t = { id: tidyAddress(o.id).toLowerCase(), label: tidy(o.label) };
      note(`contactForm.types.${i}.label`, labelProblem(t.label, "kind of enquiry", MAX_LABEL));
      if (!TYPE_ID.test(t.id)) note(`contactForm.types.${i}.label`, "This kind is missing its id. Remove it and add it again.");
      else if (types.some((x) => x.id === t.id)) note(`contactForm.types.${i}.label`, "Two kinds have the same id. Remove one and add it again.");
      else if (types.some((x) => x.label.toLowerCase() === t.label.toLowerCase())) note(`contactForm.types.${i}.label`, "Another kind already has these words.");
      types.push(t);
    });
  }

  let keepNotAFitMonths: number | null = D.keepNotAFitMonths;
  if ("keepNotAFitMonths" in raw) {
    const k = raw.keepNotAFitMonths;
    keepNotAFitMonths = k == null || k === "" ? null : Number(k);
    if (keepNotAFitMonths !== null && !(KEEP_CHOICES as readonly number[]).includes(keepNotAFitMonths)) {
      note("contactForm.keepNotAFitMonths", `Choose ${KEEP_CHOICES.join(", ")} months, or keep them.`);
    }
  }
  return { enabled, heading, intro, fields, types, consent, submitLabel, thanks, keepNotAFitMonths };
}

/**
 * Checks settings sent by Studio. Returns the tidied settings, or every problem found (each with the field
 * it belongs to). Fields left out keep their default (a missing or null contactForm is the default form).
 */
export function checkWebSettings(input: unknown): WebCheck {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, problems: [{ field: "", message: "Send the web settings." }] };
  const raw = input as Record<string, unknown>;
  const problems: WebProblem[] = [];
  const note = (field: string, message: string | null): void => { if (message) problems.push({ field, message }); };
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

  const button = (key: "headerButton" | "heroPrimary" | "heroSecondary", what: string): WebButton => {
    const given = key in raw ? obj(raw[key]) : DEFAULT_WEB_SETTINGS[key];
    const b = { label: tidy(given.label), target: currentTarget(tidyAddress(given.target)) };
    note(`${key}.label`, labelProblem(b.label, what));
    note(`${key}.target`, targetProblem(b.target));
    return b;
  };
  const headerButton = button("headerButton", "header button");
  const heroPrimary = button("heroPrimary", "first button");
  const heroSecondary = button("heroSecondary", "second button");

  const contactEmail = "contactEmail" in raw ? tidyAddress(raw.contactEmail) : DEFAULT_WEB_SETTINGS.contactEmail;
  note("contactEmail", !contactEmail ? "Add the email address enquiries go to." : isEmail(contactEmail) ? null : "Enter one email address, like hello@example.org");
  const contactButtonLabel = "contactButtonLabel" in raw ? tidy(raw.contactButtonLabel) : DEFAULT_WEB_SETTINGS.contactButtonLabel;
  note("contactButtonLabel", labelProblem(contactButtonLabel, "email button"));

  const givenSocial = "social" in raw ? obj(raw.social) : DEFAULT_WEB_SETTINGS.social;
  const social = Object.fromEntries(SOCIALS.map((s) => {
    const url = tidyAddress(givenSocial[s.id]);
    if (url) note(`social.${s.id}`, httpsProblem(url));
    return [s.id, url];
  })) as Record<SocialId, string>;

  const givenLinks = "footerLinks" in raw ? raw.footerLinks : DEFAULT_WEB_SETTINGS.footerLinks;
  const footerLinks: WebLink[] = [];
  if (!Array.isArray(givenLinks)) note("footerLinks", "Send the footer links as a list.");
  else {
    if (givenLinks.length > MAX_FOOTER_LINKS) note("footerLinks", `Use at most ${MAX_FOOTER_LINKS} footer links.`);
    givenLinks.slice(0, MAX_FOOTER_LINKS).forEach((v, i) => {
      const l = { label: tidy(obj(v).label), url: currentTarget(tidyAddress(obj(v).url)) };
      note(`footerLinks.${i}.label`, labelProblem(l.label, "link"));
      note(`footerLinks.${i}.url`, targetProblem(l.url));
      footerLinks.push(l);
    });
  }

  const contactForm = checkContactForm(raw.contactForm, note);

  if (problems.length) return { ok: false, problems };
  return { ok: true, settings: { headerButton, heroPrimary, heroSecondary, contactEmail, contactButtonLabel, social, footerLinks, contactForm } };
}

/** The settings as stored (possibly from an older version, or damaged): what can be used, else the defaults. */
export function storedWebSettings(value: string | null | undefined): WebSettings {
  if (!value) return DEFAULT_WEB_SETTINGS;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return DEFAULT_WEB_SETTINGS; }
  const checked = checkWebSettings(parsed);
  return checked.ok ? checked.settings : DEFAULT_WEB_SETTINGS;
}

/** The social links that are set, in the order they are shown. */
export const socialLinks = (s: WebSettings): { id: SocialId; label: string; url: string }[] =>
  SOCIALS.filter((x) => s.social[x.id]).map((x) => ({ id: x.id, label: x.label, url: s.social[x.id] }));

/** The pages the router function fills in: the homepage ("/", app/index.html) and the contact page ("/contact", app/contact/index.html). */
export type SitePage = "home" | "contact";

/**
 * Where the build puts a page as Vite made it (relative to the project root), for the function that serves
 * it to fill in. Kept out of the output folder on purpose: a dist/index.html (or dist/contact/index.html)
 * would be served as a file and the function would never run. vercel.json's includeFiles ships them with
 * the function. `out` is the build's output folder (dist, or SV_OUT).
 */
export const pageTemplateFile = (out: string, page: SitePage): string => `build/${out.split(/[\\/]/).filter(Boolean).pop() ?? "dist"}/${page}.html`;
export const homeTemplateFile = (out: string): string => pageTemplateFile(out, "home");
