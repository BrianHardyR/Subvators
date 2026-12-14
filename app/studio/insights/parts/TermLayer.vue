<script setup lang="ts">
// The one bubble for every term on the page: its definition on hover, focus or tap, kept inside the
// screen; for terms with values, the values to change for this form (saved for everyone on the team).
import { nextTick, onMounted, onUnmounted, reactive, ref } from "vue";
import { postJson } from "@/lib/api.js";
import type { AnalysisReply, AnalysisValues } from "@shared/api/insights.js";
import * as S from "../stats.js";
import { EDIT, custom, defOf, num, type Editable } from "../glossary.js";
import { useInsights } from "../context.js";

const ctx = useInsights();
const tipEl = ref<HTMLElement | null>(null);
const editEl = ref<HTMLElement | null>(null);
const tip = reactive({ for: null as HTMLElement | null, text: "" });
const edit = reactive({ for: null as HTMLElement | null, key: "", ed: null as Editable | null, values: [] as string[], defaults: [] as number[], err: "", busy: false });

function place(el: HTMLElement | null, b: HTMLElement, width: number): void {
  if (!el) return;
  const r = b.getBoundingClientRect(), W = document.documentElement.clientWidth, w = Math.min(width, W - 24);
  el.style.width = `${w}px`;
  el.style.left = `${Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2))}px`;
  const h = el.offsetHeight;
  let top = r.top - h - 8;
  if (top < 8) top = r.bottom + 8;
  el.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, top))}px`;
}
function showTip(b: HTMLElement): void {
  if (edit.for) return; // the value editor is open: don't cover it
  const k = b.dataset.k ?? "";
  tip.for = b;
  tip.text = defOf(k) + (EDIT[k] ? " Tap to change." : "");
  void nextTick(() => place(tipEl.value, b, 280));
}
const hideTip = (): void => { tip.for = null; };

function openEditor(b: HTMLElement): void {
  hideTip();
  const key = b.dataset.k ?? "", ed = EDIT[key];
  if (!ed) return;
  const cur = S.settings()[ed.key], def = S.defaults()[ed.key];
  Object.assign(edit, { for: b, key, ed, values: (Array.isArray(cur) ? cur : [cur]).map(num), defaults: Array.isArray(def) ? def : [def], err: "", busy: false });
  void nextTick(() => {
    place(editEl.value, b, 320);
    const first = editEl.value?.querySelector("input");
    first?.focus({ preventScroll: true });
    first?.select();
  });
}
function closeEditor(): void {
  const b = edit.for;
  if (!b) return;
  edit.for = null;
  if (document.body.contains(b)) b.focus({ preventScroll: true });
}
async function send(value: number | number[]): Promise<void> {
  const ed = edit.ed, dash = ctx.dash.value;
  if (!ed || !dash) return;
  const next: AnalysisValues = S.settings();
  (next as Record<string, unknown>)[ed.key] = value;
  const same = JSON.stringify(next) === JSON.stringify(S.defaults());
  edit.busy = true; edit.err = "";
  try {
    const r = await postJson<AnalysisReply>("/api/insights/analysis", { form: dash.D.form.id, analysis: same ? null : next });
    S.configure(r.analysis);
    closeEditor();
    await ctx.reload();
  } catch (e) {
    edit.err = e instanceof Error ? e.message : String(e);
  } finally { edit.busy = false; }
}
function save(): void {
  if (edit.values.some((v) => String(v).trim() === "" || !isFinite(Number(v)))) { edit.err = "Fill in every box with a number."; return; }
  const v = edit.values.map(Number);
  void send(edit.ed?.key === "minN" ? (v[0] ?? 0) : v);
}
function reset(): void { const d = edit.defaults; void send(edit.ed?.key === "minN" ? (d[0] ?? 0) : d); }

// ---------- document listeners ----------
const termOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? (t.closest(".term") as HTMLElement | null) : null);
function onOver(e: MouseEvent): void { const b = termOf(e.target); if (b) showTip(b); else if (tip.for && !tip.for.matches(":focus")) hideTip(); }
function onFocusIn(e: FocusEvent): void { const b = termOf(e.target); if (b && b === e.target) showTip(b); }
function onFocusOut(e: FocusEvent): void { if (e.target === tip.for) hideTip(); }
function onClick(e: MouseEvent): void {
  if (edit.for && editEl.value?.contains(e.target as Node)) return;
  const b = termOf(e.target);
  if (b && EDIT[b.dataset.k ?? ""]) { if (edit.for === b) closeEditor(); else openEditor(b); return; }
  closeEditor();
  if (b) showTip(b); else hideTip();
}
function onKey(e: KeyboardEvent): void { if (e.key === "Escape") { if (edit.for) closeEditor(); else hideTip(); } }
// Follow the term while scrolling; close the definition once its term leaves the screen.
function onScroll(): void {
  if (edit.for) place(editEl.value, edit.for, 320);
  if (!tip.for) return;
  const r = tip.for.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) hideTip(); else place(tipEl.value, tip.for, 280);
}
onMounted(() => {
  document.addEventListener("mouseover", onOver);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  window.addEventListener("scroll", onScroll, { passive: true });
});
onUnmounted(() => {
  document.removeEventListener("mouseover", onOver);
  document.removeEventListener("focusin", onFocusIn);
  document.removeEventListener("focusout", onFocusOut);
  document.removeEventListener("click", onClick);
  document.removeEventListener("keydown", onKey);
  window.removeEventListener("scroll", onScroll);
});
</script>

<template>
  <div v-if="tip.for" ref="tipEl" class="termtip" role="tooltip">{{ tip.text }}</div>
  <div v-if="edit.for && edit.ed" ref="editEl" class="termedit" role="dialog" :aria-label="edit.ed.title" @keydown.enter="($event.target as HTMLElement).tagName === 'INPUT' && save()">
    <p class="tetitle">{{ edit.ed.title }}</p>
    <p class="tedef">{{ defOf(edit.key) }}</p>
    <div class="tefields">
      <label v-for="(box, i) in edit.ed.boxes" :key="box" :for="`tv-${edit.ed.key}-${i}`">
        <span>{{ box }}</span>
        <input :id="`tv-${edit.ed.key}-${i}`" v-model="edit.values[i]" type="number" inputmode="decimal" :step="edit.ed.key === 'minN' ? '1' : 'any'" min="0" :aria-label="`${edit.ed.title}: ${box}`">
      </label>
    </div>
    <p class="tenote">{{ custom(edit.ed.key) ? "Changed for this form. " : "" }}Default: {{ edit.defaults.map(num).join(" · ") }}{{ ["v", "rho", "eps"].includes(edit.ed.key) ? " (Cohen)" : "" }}. Applies to everyone on the team, for this form.</p>
    <p v-if="edit.err" class="error">{{ edit.err }}</p>
    <div class="teacts">
      <button type="button" class="button small" :disabled="edit.busy" @click="save">Save</button>
      <button type="button" class="link" :disabled="edit.busy" @click="reset">Reset to default</button>
      <button type="button" class="link" @click="closeEditor">Cancel</button>
    </div>
  </div>
</template>
