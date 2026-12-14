// Reply of GET /api/home: everything Studio's Home tab shows.
import type { Mode } from "../form.js";

export type HomeForm = {
  id: string;
  title: string;
  mode: Mode;
  status: "draft" | "published" | "closed";
  closesAt: string | null;
  latest: number;
  published: number | null;
  responses: number;
  lastAnswer: string | null;
  updated: string;
  /** The total answers aimed for, when targets set one. */
  target: number | null;
};

export type InProgress = Pick<HomeForm, "id" | "title" | "mode" | "responses" | "target" | "lastAnswer"> & {
  today: number;
  /** Answers on each of the last 7 local days, oldest first; the last is today. */
  week: number[];
};

export type AttentionKind = "translation" | "quiet" | "publish" | "empty" | "target" | "team";
export type Attention = { kind: AttentionKind; form?: string; title: string; sub: string };

/** For people who can see enquiries: how many are new, and open ones whose follow-up day has passed. */
export type HomeEnquiries = { fresh: number; overdue: { id: string; name: string; organisation: string; followUp: string }[] };

export type HomeReply = { recent: HomeForm[]; inProgress: InProgress[]; attention: Attention[]; enquiries?: HomeEnquiries };
