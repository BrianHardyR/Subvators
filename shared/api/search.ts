// GET /api/search?q=&scope= : meaning-based search for the team.

export type SearchScope = "all" | "forms" | "answers";
export type SearchKind = "form" | "question" | "answer";

export type SearchResult = {
  kind: SearchKind;
  text: string;
  /** Where it is, such as "Question in <form title>". */
  sub: string;
  form: string;
  test: boolean;
  /** How many identical texts were folded into this one. */
  more: number;
  score: number;
};

export type SearchReply = { results: SearchResult[]; pending?: number; note?: string | null };
