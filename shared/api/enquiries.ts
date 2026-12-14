// Replies of the enquiries endpoints: the website's contact form (public) and Team › Enquiries in Studio
// ("enquiries" to see them, "enquiries.manage" to work on them).
import type { Stage, EnquiryProblem } from "../enquiries.js";
import type { EnquiryType } from "../web-settings.js";

/** POST /api/public/contact (asked for JSON): sent. */
export type ContactSent = { ok: true };
/** POST /api/public/contact refused (400, 403, 429): the first message, and every problem by field. `token`: send again with a new token. */
export type ContactRefused = { error: string; problems?: EnquiryProblem[]; token?: true };
/** GET /api/public/contact: a fresh form token (the website's script asks once someone starts typing). */
export type ContactToken = { token: string };

/** One row of the inbox. */
export type EnquirySummary = {
  id: string;
  created: string;
  name: string;
  organisation: string;
  typeId: string;
  typeLabel: string;
  stage: Stage;
  owner: string | null;
  followUp: string | null;
  /** Nobody has opened it yet. */
  unread: boolean;
};
/** Someone an enquiry can be given to: an active member who can see enquiries. */
export type EnquiryOwner = { email: string; name: string };

/** GET /api/enquiries?stage=&type=&owner=&q= */
export type EnquiriesList = {
  enquiries: EnquirySummary[];
  /** How many match the other filters, per stage (for the stage pills). */
  counts: Record<Stage | "all", number>;
  /** The kinds of enquiry to filter by: the form's, then older ones still on enquiries. */
  types: EnquiryType[];
  owners: EnquiryOwner[];
  /** More matched than are listed (the newest are listed). */
  more: boolean;
};

/** A note someone wrote, or a change (stage, owner, follow-up) recorded for the history. */
export type EnquiryNote = { id: number; kind: "note" | "event"; author: string | null; authorName: string | null; text: string; at: string };

export type Enquiry = EnquirySummary & {
  email: string;
  phone: string;
  message: string;
  consentAt: string;
  /** The page it was sent from, the button that led there, the site someone came from, and the campaign (utm_*). */
  source: { page: string; via: string; referrer: string; utmSource: string; utmMedium: string; utmCampaign: string };
  firstReplyAt: string | null;
  updated: string;
  readAt: string | null;
  ownerName: string | null;
};

/** GET /api/enquiries/get?id= (opening it marks it read) */
export type EnquiryReply = { enquiry: Enquiry; notes: EnquiryNote[]; owners: EnquiryOwner[]; stages: { id: Stage; label: string }[] };
/** POST /api/enquiries/update {id, stage?, owner?, followUp?, note?} */
export type EnquiryUpdated = { ok: true } & EnquiryReply;
/** POST /api/enquiries/delete {id} */
export type EnquiryDeleted = { ok: true };

/** A count per group, for the dashboard's charts. */
export type Tally = { key: string; label: string; value: number };
/** GET /api/enquiries/dashboard */
export type EnquiriesDashboard = {
  total: number;
  open: number;
  won: number;
  notAFit: number;
  /** Won out of the enquiries that are no longer open (won or not a fit); null before any is. */
  conversion: number | null;
  /** Average hours from arriving to the first reply (moved to Contacted or In conversation); null before any. */
  avgReplyHours: number | null;
  replied: number;
  overdue: number;
  byStage: Tally[];
  byType: Tally[];
  bySource: Tally[];
  /** The last 12 months, oldest first ("2026-01"). */
  byMonth: Tally[];
  /** Messages turned away as likely spam in the last `days` days, by reason (shared/enquiries.ts SPAM_REASONS). */
  spam: { days: number; total: number; byReason: Tally[] };
};
