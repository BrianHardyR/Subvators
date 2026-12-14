// Reply of GET /api/health. Shows no data or secret values. The details of a reachable database are only
// for signed-in team members; anyone else gets "hidden" (it works) and the setup problems.

export type HealthReply =
  | { ok: false; database: "refused"; databaseId: string; problems: string[] }
  | { ok: false; database: "unreachable"; problems: string[] }
  | { ok: boolean; database: "hidden"; problems: string[] }
  | {
      ok: boolean;
      database: "reachable";
      /** A short fingerprint of the database address: the same id means the same data. */
      databaseId: string;
      pinned: boolean;
      regions: { database: string; functions: string };
      /** When the database was first set up. */
      since: string | null;
      warnings: string[];
      /** Migrations applied, and how many this code has. */
      schema: number;
      expected: number;
      problems: string[];
    };
