// The public website's settings: its buttons, contact email, social links and footer links. Changed in
// Studio under Team › Website › Web settings (the "website" scope), stored in app_settings under "website",
// and filled into the homepage by the function that serves "/" (api/_lib/website.ts).
//
// DEFAULT_WEB_SETTINGS is exactly what app/index.html says, so the page reads the same before anything is
// saved and whenever the settings can't be read (a test checks the two match). checkWebSettings is the one
// set of rules: the server refuses what it refuses, and Studio shows the same messages beside each field.

/** A button: its words and where it goes (#section, https:// address, mailto: or tel:). */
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
  { id: "contact", label: "Contact (the footer)" },
] as const;

export type WebSettings = {
  /** The button at the right of the header ("Partner"). */
  headerButton: WebButton;
  /** The first page's two buttons. */
  heroPrimary: WebButton;
  heroSecondary: WebButton;
  /** Where "Start a conversation" sends email, and the email in the page's search-engine details. */
  contactEmail: string;
  /** The words on the footer's email button. */
  contactButtonLabel: string;
  /** A web address per network; empty means it isn't shown. Shown in the footer and as the page's sameAs. */
  social: Record<SocialId, string>;
  /** Up to MAX_FOOTER_LINKS more links in the footer, shown before the social links. */
  footerLinks: WebLink[];
  /**
   * The website's contact form (the next step: enquiries). Kept here so all website settings live in one
   * place; null until it is built. Saving web settings keeps whatever is stored here as it is.
   */
  contactForm: null;
};

export const MAX_LABEL = 40;
export const MAX_URL = 500;
export const MAX_EMAIL = 254;
export const MAX_FOOTER_LINKS = 4;

export const DEFAULT_WEB_SETTINGS: WebSettings = {
  headerButton: { label: "Partner", target: "#contact" },
  heroPrimary: { label: "See partners", target: "#ledger" },
  heroSecondary: { label: "Partner with us", target: "#contact" },
  contactEmail: "hello@subvatorshub.org",
  contactButtonLabel: "Start a conversation",
  social: { instagram: "https://www.instagram.com/subvators_hub3/", linkedin: "", facebook: "", x: "", youtube: "", whatsapp: "", tiktok: "" },
  footerLinks: [{ label: "subvators.org", url: "https://subvators.org/" }],
  contactForm: null,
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

/** Problem with where a button or link goes, or null: a section (#contact), https://, mailto: or tel:. */
export function targetProblem(v: string): string | null {
  if (!v) return "Say where it goes.";
  if (v.startsWith("#")) return SECTIONS.some((s) => "#" + s.id === v) ? null : `There's no section called ${v.slice(0, 40)} on the page.`;
  if (/^mailto:/i.test(v)) return isEmail(v.slice(7)) ? null : "Enter one email address, like hello@example.org";
  if (/^tel:/i.test(v)) return TEL.test(v.slice(4)) ? null : "Enter a phone number with only digits, like +254700000000";
  return httpsProblem(v);
}

// Text as shown: spaces collapsed, ends trimmed.
const tidy = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v)).replace(/\s+/g, " ").trim();
const tidyAddress = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function labelProblem(v: string, what: string): string | null {
  if (!v) return `Give the ${what} some words.`;
  if (/[\u0000-\u001f\u007f]/.test(v)) return "Use plain text.";
  return v.length > MAX_LABEL ? `Use at most ${MAX_LABEL} characters.` : null;
}

/**
 * Checks settings sent by Studio. Returns the tidied settings, or every problem found (each with the field
 * it belongs to). Fields left out keep their default. contactForm is never taken from the input.
 */
export function checkWebSettings(input: unknown): WebCheck {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, problems: [{ field: "", message: "Send the web settings." }] };
  const raw = input as Record<string, unknown>;
  const problems: WebProblem[] = [];
  const note = (field: string, message: string | null): void => { if (message) problems.push({ field, message }); };
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

  const button = (key: "headerButton" | "heroPrimary" | "heroSecondary", what: string): WebButton => {
    const given = key in raw ? obj(raw[key]) : DEFAULT_WEB_SETTINGS[key];
    const b = { label: tidy(given.label), target: tidyAddress(given.target) };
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
      const l = { label: tidy(obj(v).label), url: tidyAddress(obj(v).url) };
      note(`footerLinks.${i}.label`, labelProblem(l.label, "link"));
      note(`footerLinks.${i}.url`, targetProblem(l.url));
      footerLinks.push(l);
    });
  }

  if (problems.length) return { ok: false, problems };
  return { ok: true, settings: { headerButton, heroPrimary, heroSecondary, contactEmail, contactButtonLabel, social, footerLinks, contactForm: null } };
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

/**
 * Where the build puts the homepage as Vite made it (relative to the project root), for the function that
 * serves "/" to fill in. It is kept out of the output folder on purpose: a dist/index.html would be served as
 * a file for "/" and the function would never run. vercel.json's includeFiles ships it with the function.
 * `out` is the build's output folder (dist, or SV_OUT).
 */
export const homeTemplateFile = (out: string): string => `build/${out.split(/[\\/]/).filter(Boolean).pop() ?? "dist"}/home.html`;
