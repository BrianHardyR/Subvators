// Reply of GET /api/health. Shows no data or secret values. Anyone gets only whether it works ("hidden");
// what is wrong (setting names included) and the details of the database are for signed-in team members.

export type HealthReply =
  | {
      ok: boolean;
      database: "hidden";
      /** Something in the website's settings needs fixing; which one is shown to the team only (or in the logs). */
      setupProblem: boolean;
    }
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
