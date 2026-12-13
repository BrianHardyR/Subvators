// Applies database migrations. Uses TURSO_DATABASE_URL if set, otherwise the local .data/dev.db file.
import { mkdirSync } from "node:fs";
import { all, db } from "../api/_lib/db.js";

if (!process.env.TURSO_DATABASE_URL) mkdirSync(".data", { recursive: true });
const c = await db();
const rows = await all<{ id: number; name: string; applied_at: string }>(c, "SELECT id, name, applied_at FROM _migrations ORDER BY id");
for (const r of rows) console.log(`${r.id}  ${r.name}  (${r.applied_at})`);
