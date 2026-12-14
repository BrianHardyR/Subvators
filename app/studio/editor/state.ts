// The form being edited, shared by the editor's parts (provide/inject): the definition, where it stands
// in Studio, its AI comments, the language on screen, unsaved changes, and the line under the save button.
import { computed, inject, provide, reactive, type ComputedRef, type InjectionKey } from "vue";
import type { FormDefinition } from "@shared/form.js";
import type { FormSaved } from "@shared/api/forms.js";
import { ApiError, postJson } from "@/lib/api.js";
import { queryClient } from "@/lib/query.js";
import { forget, keep } from "./keep.js";
import { dropEmptyAnswers, langName, tidy, type Note } from "./model.js";

export type Problems = { errors: string[]; warnings: string[] };
export type StatusKind = "" | "ok" | "bad" | "muted";
export type EditorState = {
  def: FormDefinition;
  /** The version saved in Studio, null until the first save. */
  version: number | null;
  status: "new" | "draft" | "published";
  notes: Note[];
  lang: string;
  dirty: boolean;
  problems: Problems | null;
  showResolved: boolean;
  saving: boolean;
  message: { text: string; kind: StatusKind };
};
export type EditorInit = Pick<EditorState, "def" | "version" | "status" | "notes" | "lang" | "dirty" | "problems">;

export type Editor = {
  st: EditorState;
  /** The form's main language. */
  main: ComputedRef<string>;
  /** Editing a translation rather than the main language. */
  other: ComputedRef<boolean>;
  name: (code: string) => string;
  /** Something changed: mark unsaved and keep a copy on this device shortly. */
  changed: () => void;
  say: (text: string, kind?: StatusKind) => void;
  keepNow: () => void;
  save: () => Promise<boolean>;
  /** Stop the pending copy (the editor is closing). */
  stop: () => void;
};

/** Problems sent with a refused save (FormProblems). */
const strings = (v: unknown): string[] | null => (Array.isArray(v) ? v.map(String) : null);

const KEY: InjectionKey<Editor> = Symbol("editor");

export function createEditor(init: EditorInit): Editor {
  const st = reactive<EditorState>({ ...init, showResolved: false, saving: false, message: { text: "", kind: "" } });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let edits = 0; // counts changes, so a save only clears "unsaved" for the form it sent
  const main = computed(() => st.def.languages[0] ?? "en");
  const say = (text: string, kind: StatusKind = ""): void => { st.message = { text, kind }; };

  function keepNow(): void {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!st.dirty || !st.def.id) return;
    const ok = keep({ def: st.def, notes: st.notes, lang: st.lang, base: st.version, status: st.status });
    if (ok && !st.message.text) say("Changes kept on this device until you save.", "muted");
  }
  function stop(): void { if (timer) { clearTimeout(timer); timer = null; } }

  async function save(): Promise<boolean> {
    if (st.saving) return false;
    dropEmptyAnswers(st.def);
    tidy(st.def);
    st.saving = true;
    const at = edits; // the form as sent; edits made while it travels are not part of this save
    try {
      const r = await postJson<FormSaved>("/api/forms", { definition: st.def });
      st.version = r.version; st.status = "draft";
      st.problems = { errors: [], warnings: r.warnings ?? [] };
      if (edits === at) {
        stop();
        st.dirty = false;
        forget(st.def.id);
        say(`Saved as version ${r.version}. Test it on a phone, then publish it from the form's Publishing page.`, "ok");
      } else {
        keepNow();
        say(`Saved as version ${r.version}. Changes made since are not saved yet.`, "muted");
      }
      void queryClient.invalidateQueries();
      return true;
    } catch (e) {
      const errors = e instanceof ApiError ? strings(e.data.errors) : null;
      if (e instanceof ApiError && errors) {
        st.problems = { errors, warnings: strings(e.data.warnings) ?? [] };
        say("Not saved: fix the problems listed above the save button.", "bad");
      } else say(e instanceof Error ? e.message : String(e), "bad");
      return false;
    } finally { st.saving = false; }
  }

  return {
    st, main,
    other: computed(() => st.lang !== main.value),
    name: (code) => langName(st.def, code),
    changed: () => {
      edits++;
      st.dirty = true;
      say("");
      if (timer) clearTimeout(timer);
      timer = setTimeout(keepNow, 500);
    },
    say, keepNow, save, stop,
  };
}

export const provideEditor = (ed: Editor): void => provide(KEY, ed);
export function useEditor(): Editor {
  const ed = inject(KEY);
  if (!ed) throw new Error("useEditor() outside the editor");
  return ed;
}

/** A new form New form hands to the editor, with the line to show once it opens. */
export type Handoff = { def: FormDefinition; notes: Note[]; problems: Problems | null; message: { text: string; kind: StatusKind } };
let handoff: Handoff | null = null;
export function handOff(h: Handoff): void { handoff = h; }
/** The form New form just started, if it is this one. */
export function takeHandoff(id: string): Handoff | null {
  const h = handoff;
  handoff = null;
  return h && h.def.id === id ? h : null;
}
