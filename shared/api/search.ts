// GET /api/search?q=&scope= : meaning-based search for the team.

export type SearchScope = "all" | "forms" | "answers" | "analysis";
/** finding: a "What's related" link; model: a saved model; theme: an AI theme. */
export type SearchKind = "form" | "question" | "answer" | "finding" | "model" | "theme";

/** Where a result opens in Insights: a section, and the card to scroll to or the saved model to run. */
export type SearchLink = { page: "questions" | "analysis"; hash?: string; model?: string };

export type SearchResult = {
  kind: SearchKind;
  text: string;
  /** Where it is, such as "Question in <form title>". */
  sub: string;
  form: string;
  /** Its place in Insights; null for a form, which opens its own page. */
  link: SearchLink | null;
  test: boolean;
  /** How many identical texts were folded into this one. */
  more: number;
  score: number;
};

export type SearchReply = { results: SearchResult[]; pending?: number; note?: string | null };
