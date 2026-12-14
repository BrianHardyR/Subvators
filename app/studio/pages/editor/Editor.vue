<script setup lang="ts">
// The form editor (/forms/:form/edit). Opens the latest version from Studio, or a new form kept on this
// device, and offers to restore unsaved changes kept here. Ctrl/Cmd+S saves; leaving with unsaved
// changes asks first (they stay kept on this device either way). Publishing is on the form's Publishing page.
import { computed, onMounted, onUnmounted, shallowRef, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from "vue-router";
import type { FormDetail, FormsList } from "@shared/api/forms.js";
import { ApiError, getJson } from "@/lib/api.js";
import { confirmDialog } from "@/lib/dialog.js";
import { keys, queryClient } from "@/lib/query.js";
import { when } from "@/lib/format.js";
import QueryState from "@/studio/components/QueryState.vue";
import { usePage } from "@/studio/page.js";
import EditorBody from "@/studio/editor/EditorBody.vue";
import { forget, kept } from "@/studio/editor/keep.js";
import { normNotes } from "@/studio/editor/model.js";
import { createEditor, takeHandoff, type Editor } from "@/studio/editor/state.js";

const route = useRoute();
const formId = computed(() => String(route.params.form ?? ""));
const ed = shallowRef<Editor | null>(null);
const loading = ref(true);
const error = ref<unknown>(null);

usePage(() => {
  const e = ed.value;
  const title = e ? e.st.def.title[e.main.value] || formId.value : "Edit form";
  // A form never saved has no page yet: back goes to the list.
  if (!e || !e.st.version) return { title, back: { to: { name: "forms" }, label: "Forms" } };
  return { title, back: { to: { name: "form", params: { form: formId.value } }, label: "Form" } };
});

/** Whether Studio has a form with this id (from the form list, so a new form costs no failed request). */
async function inStudio(id: string): Promise<boolean> {
  const list = await queryClient.fetchQuery({ queryKey: keys.forms, queryFn: () => getJson<FormsList>("/api/forms") });
  return list.forms.some((f) => f.id === id);
}

async function open(): Promise<void> {
  loading.value = true; error.value = null;
  const k = kept(formId.value);
  const h = takeHandoff(formId.value);
  let r: FormDetail;
  try {
    // A new form, just started on New form or kept on this device and not saved to Studio yet.
    if ((h || (k && !k.base)) && !(await inStudio(formId.value))) {
      if (h) {
        ed.value = createEditor({ def: h.def, version: null, status: "new", notes: h.notes, lang: h.def.languages[0] ?? "en", dirty: true, problems: h.problems });
        ed.value.keepNow();
        ed.value.say(h.message.text, h.message.kind);
      } else if (k) {
        ed.value = createEditor({ def: k.def, version: null, status: "new", notes: normNotes(k.notes), lang: k.def.languages.includes(k.lang) ? k.lang : k.def.languages[0] ?? "en", dirty: true, problems: null });
        ed.value.say("Picked up where you left off. Save to keep it in Studio.", "ok");
      }
      loading.value = false;
      return;
    }
    r = await getJson<FormDetail>(`/api/forms/get?id=${encodeURIComponent(formId.value)}`);
  } catch (e) {
    error.value = e instanceof ApiError && e.status === 404 ? new Error("No form with that id. It may never have been saved to Studio.") : e;
    loading.value = false;
    return;
  }
  const e = createEditor({ def: r.definition, version: r.version, status: r.status, notes: [], lang: r.definition.languages[0] ?? "en", dirty: false, problems: { errors: r.errors, warnings: r.warnings } });
  ed.value = e;
  loading.value = false;
  if (!k) return;
  const newer = k.base !== r.version;
  const note = !newer ? "" : k.base
    ? `Version ${r.version} has been saved since you started (you were editing version ${k.base}). Your copy replaces it when you save, so check nothing new is lost.`
    : "The form has been saved in Studio since. Your copy replaces it when you save, so check nothing new is lost.";
  const yes = await confirmDialog({
    title: "Pick up your unsaved changes?",
    body: `You changed this form on this device on ${when(k.savedAt)} but didn't save it to Studio.`,
    note, ok: "Restore my changes", cancel: "Discard them",
  });
  if (ed.value !== e) return; // moved on meanwhile
  if (yes) {
    e.st.def = k.def;
    e.st.notes = normNotes(k.notes);
    e.st.lang = k.def.languages.includes(k.lang) ? k.lang : k.def.languages[0] ?? "en";
    e.st.dirty = true;
    e.say("Your unsaved changes are back. Save to keep them in Studio.", "ok");
  } else forget(formId.value);
}

const dirty = computed(() => Boolean(ed.value?.st.dirty));

// Kept on this device at once when the tab is hidden or the page goes away.
function onHidden(): void { if (document.visibilityState === "hidden") ed.value?.keepNow(); }
function onPageHide(): void { ed.value?.keepNow(); }
function onBeforeUnload(e: BeforeUnloadEvent): void { if (dirty.value) { e.preventDefault(); e.returnValue = ""; } }
function onKey(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "s" || !ed.value) return;
  e.preventDefault();
  if (document.querySelector("dialog[open]")) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur(); // run any rename-on-blur first
  void ed.value.save();
}

onMounted(() => {
  void open();
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("keydown", onKey);
});
onUnmounted(() => {
  ed.value?.keepNow();
  ed.value?.stop();
  document.removeEventListener("visibilitychange", onHidden);
  window.removeEventListener("pagehide", onPageHide);
  window.removeEventListener("beforeunload", onBeforeUnload);
  document.removeEventListener("keydown", onKey);
});

// Another form's editor at the same page (from search, say): keep this one's work, then open that one.
watch(formId, (id, old) => {
  if (id === old || !id || route.name !== "form-edit") return; // leaving the editor unmounts it instead
  ed.value?.keepNow();
  ed.value?.stop();
  ed.value = null;
  void open();
});

// Leaving doesn't lose the work (it's kept on this device), but it isn't in Studio yet.
onBeforeRouteUpdate((to, from) => (to.params.form === from.params.form ? true : askToLeave()));
onBeforeRouteLeave(askToLeave);
async function askToLeave(): Promise<boolean> {
  if (!dirty.value) return true;
  const leave = await confirmDialog({
    title: "Leave this form?",
    body: "Your changes aren't saved to Studio yet, so nobody else can see or use them. They're kept on this device: open this form again to pick up where you left off.",
    ok: "Leave", cancel: "Keep editing",
  });
  if (leave) ed.value?.keepNow();
  return leave;
}
</script>

<template>
  <QueryState :loading="loading" :error="error" label="Opening the form…" @retry="open">
    <EditorBody v-if="ed" :key="formId" :ed="ed" />
  </QueryState>
</template>
