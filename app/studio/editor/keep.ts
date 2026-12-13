// Forms being edited are copied to this device (localStorage, "sv-ed-" + form id), so a closed tab, a crash
// or a dropped connection doesn't lose work. A copy goes when the form is saved to Studio, when someone
// discards it, and at sign-out (forgetAll). Only the form itself is kept: never answers.
import type { FormDefinition } from "@shared/form.js";
import type { Note } from "./model.js";

const PREFIX = "sv-ed-";

/** What is kept: the form, its AI comments, the language on screen, the Studio version it started from. */
export type Kept = {
  def: FormDefinition;
  notes: Note[];
  lang: string;
  /** The saved version the changes started from; null for a form never saved to Studio. */
  base: number | null;
  status: "new" | "draft" | "published";
  savedAt: string;
};

function isKept(v: unknown, id?: string): v is Kept {
  if (!v || typeof v !== "object") return false;
  const def = (v as { def?: unknown }).def;
  if (!def || typeof def !== "object") return false;
  const d = def as Partial<FormDefinition>;
  return typeof d.id === "string" && Array.isArray(d.languages) && Array.isArray(d.questions) && (id === undefined || d.id === id);
}

export function kept(id: string): Kept | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PREFIX + id) ?? "null");
    if (!isKept(v, id)) return null;
    return { ...v, notes: Array.isArray(v.notes) ? v.notes : [], base: v.base ?? null };
  } catch { return null; }
}

/** Every copy on this device, the latest change first. */
export function keptList(): Kept[] {
  const out: Kept[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) { const v = kept(k.slice(PREFIX.length)); if (v) out.push(v); }
    }
  } catch { /* storage blocked */ }
  return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

/** Keep a copy. False when the device won't store it (full or blocked); the leave warning still protects the work. */
export function keep(copy: Omit<Kept, "savedAt">): boolean {
  try { localStorage.setItem(PREFIX + copy.def.id, JSON.stringify({ ...copy, savedAt: new Date().toISOString() })); return true; } catch { return false; }
}

export function forget(id: string): void {
  try { localStorage.removeItem(PREFIX + id); } catch { /* nothing stored */ }
}

/** At sign-out: every form kept on this device goes, so the next person on a shared phone doesn't see them. */
export function forgetAll(): void {
  try {
    const all: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(PREFIX)) all.push(k); }
    for (const k of all) localStorage.removeItem(k);
  } catch { /* nothing stored */ }
}
