// What the Insights routes send back, shared by the API and the dashboard.
import type { Answers, FormDefinition, Mode } from "../form.js";

/** Sample targets: a total, optionally split by the answers to one question. */
export type SampleTargets = {
  total: number;
  /** The question the groups are answers to, or null for a total only. */
  by: string | null;
  groups: Record<string, number>;
  /** The sample-size calculator's inputs, if it was used. */
  calc: { population: number | null; margin: number | null; confidence: number | null } | null;
};

/** A regression model the team set up; it is fitted in the browser. */
export type SavedModel = {
  name: string;
  outcome: { id: string; kind: "binary"; yes: string[] } | { id: string; kind: "number" };
  predictors: { id: string; kind: "category" | "number" }[];
};

/** The thresholds the analysis tab uses: [weak, moderate, strong] per measure. */
export type AnalysisValues = {
  stars: number[];
  v: number[];
  rho: number[];
  eps: number[];
  minN: number;
};

export type FilledBy = "respondent" | "enumerator";
export type GeoSource = "device" | "network";

/** One consented answer set, in the short form the dashboard reads. */
export type ResponseRow = {
  uid: string;
  /** Form version. */
  v: number;
  lang: string;
  /** Enumerator's name, "Withdrawn code", or null when no enumerator. */
  e: string | null;
  started: string | null;
  finished: string | null;
  received: string;
  complete: boolean;
  lat: number | null;
  lng: number | null;
  a: Answers;
  /** Tracked link's name, or null for the main link. */
  l: string | null;
  by: FilledBy | null;
  geo: GeoSource | null;
  place: { country: string | null; region: string | null; city: string | null } | null;
};

export type VersionSummary = { version: number; status: string; responses: number };

/** AI theme groupings saved for one question's written answers (see POST /api/ai/themes). */
export type SavedThemes = {
  question: string;
  /** Grouped the "Other" texts rather than the answers. */
  other: boolean;
  total: number;
  grouped: number;
  cached: boolean;
  note: string | null;
  savedAt: string;
  themes: { name: string; description: string; uids: string[]; examples: string[] }[];
};

/** GET /api/insights/data */
export type InsightsData = {
  /** With all versions together: ratings whose range changed, as { questionId: { version: [min, max] } }. */
  ratingRanges: Record<string, Record<number, [number, number]>>;
  form: { id: string; title: string; mode: Mode; status: string };
  definition: FormDefinition;
  version: number;
  allVersions: boolean;
  versions: VersionSummary[];
  test: boolean;
  counts: { total: number; refused: number; complete: number };
  responses: ResponseRow[];
  /** Names of the form's tracked links. */
  links: string[];
  enumerators: { name: string; active: boolean; responses: number; last: string | null }[];
  targets: SampleTargets | null;
  models: SavedModel[];
  analysis: AnalysisValues | null;
  themes: Record<string, SavedThemes>;
};

/** POST /api/insights/targets */
export type TargetsReply = { ok: true; targets: SampleTargets | null };
/** POST /api/insights/models */
export type ModelsReply = { ok: true; models: SavedModel[] };
/** POST /api/insights/analysis */
export type AnalysisReply = { ok: true; analysis: AnalysisValues | null };
/** POST /api/forms/sample-answers */
export type SampleAnswersReply = { ok: true; added: number; version: number };
/** POST /api/forms/sample-answers {clear: true} */
export type SampleAnswersCleared = { ok: true; removed: number };
