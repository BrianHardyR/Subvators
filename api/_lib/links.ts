// Personal share links: each team member and each enumerator gets their own tracked link per form,
// named "Shared by <name>", so the team can see who brought answers in. Made on first use; asking
// again returns the same link (and restarts it if it had been stopped).
import { randomBytes } from "node:crypto";
import type { Client } from "@libsql/client";
import { linkCode } from "./place.js";
import { one } from "./db.js";
import { messageOf } from "./http.js";

async function freeName(c: Client, form: string, base: string, sharer: string): Promise<string> {
  for (let i = 1; i < 50; i++) {
    const name = i === 1 ? base : `${base} (${i})`;
    const hit = await one<{ sharer: string | null }>(c, "SELECT sharer FROM share_links WHERE form_id = ? AND lower(name) = lower(?)", [form, name]);
    if (!hit || hit.sharer === sharer) return name;
  }
  return `${base} (${Date.now()})`;
}

export async function personalLink(c: Client, { form, sharer, name, by }: { form: string; sharer: string; name: string; by: string }): Promise<{ id: string; name: string }> {
  const find = () => one<{ id: string; name: string; active: number; opens: number }>(c, "SELECT id, name, active, opens FROM share_links WHERE form_id = ? AND sharer = ?", [form, sharer]);
  let row = await find();
  if (row && !Number(row.active)) await c.execute({ sql: "UPDATE share_links SET active = 1 WHERE id = ?", args: [row.id] });
  if (!row) {
    const label = await freeName(c, form, "Shared by " + name, sharer);
    for (let i = 0; i < 5 && !row; i++) {
      try {
        await c.execute({ sql: "INSERT INTO share_links (id, form_id, name, created_by, sharer) VALUES (?, ?, ?, ?, ?)", args: [linkCode(randomBytes(5)), form, label, by, sharer] });
      } catch (err) { if (!/UNIQUE|constraint/i.test(messageOf(err))) throw err; }
      row = await find(); // also covers two requests making it at once
    }
  }
  if (!row) throw new Error("Couldn't make a link.");
  return { id: row.id, name: row.name };
}
