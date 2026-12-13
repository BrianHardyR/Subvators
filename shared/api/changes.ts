// GET /api/changes: a number per area that goes up whenever anything in it changes.
// Keys: "responses:<form>", "links:<form>", "themes:<form>", "forms", "enumerators", "team", "settings".
export type Changes = { changes: Record<string, number> };
