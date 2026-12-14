<script setup lang="ts">
// New form (/forms/new): name the link, choose who fills it in, then let AI draft it from a brief,
// start from the sample, or start blank. New forms started on this device and not saved are listed
// first, to continue or discard.
import { computed, nextTick, onMounted, ref, useId } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import type { FormDefinition, Mode } from "@shared/form.js";
import type { AiDraftReply } from "@shared/api/ai.js";
import type { FormsList } from "@shared/api/forms.js";
import { getJson, postJson } from "@/lib/api.js";
import { keys, queryClient } from "@/lib/query.js";
import { confirmDialog } from "@/lib/dialog.js";
import { when } from "@/lib/format.js";
import { runTour } from "@/lib/tour.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import { usePage } from "@/studio/page.js";
import BusyButton from "@/studio/editor/BusyButton.vue";
import { MODE_CHOICES } from "@/studio/editor/constants.js";
import { forget, keptList, type Kept } from "@/studio/editor/keep.js";
import { blankForm, normNotes } from "@/studio/editor/model.js";
import { handOff, type Handoff } from "@/studio/editor/state.js";

usePage({ title: "New form", back: { to: { name: "forms" }, label: "Forms" } });
const router = useRouter();
const route = useRoute();
const ids = { id: useId(), mode: useId(), brief: useId(), pdf: useId() };

const id = ref("");
const mode = ref<Mode>("interviewer");
const modeHint = computed(() => MODE_CHOICES.find((m) => m.value === mode.value)?.long ?? "");
const brief = ref("");
const pdf = ref<HTMLInputElement | null>(null);
const idBox = ref<HTMLInputElement | null>(null);
const error = ref("");
const busy = ref<"" | "draft" | "sample" | "blank">("");
/** Which button the problem is about, so it shows beside it. */
const from = ref<"draft" | "starts">("draft");

const unsaved = ref<Kept[]>([]);
const refresh = (): void => { unsaved.value = keptList().filter((k) => !k.base); };
const nameOf = (k: Kept): string => k.def.title[k.def.languages[0] ?? "en"] || k.def.id;
const qcount = (k: Kept): string => `${k.def.questions.length} ${k.def.questions.length === 1 ? "question" : "questions"}`;

const linkId = computed(() => id.value.trim().toLowerCase());

/** The link name, if it is one and no form has it yet. */
async function freeId(): Promise<string | null> {
  const v = linkId.value;
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(v)) {
    error.value = `Give the form a short id: 3 to 64 lowercase letters, numbers or hyphens. It becomes the link, /s/${v || "your-id"}.`;
    return null;
  }
  try {
    const list = await queryClient.fetchQuery({ queryKey: keys.forms, queryFn: () => getJson<FormsList>("/api/forms"), staleTime: 0 });
    if (!list.forms.some((f) => f.id === v)) return v;
    error.value = `There is already a form at /s/${v}. Choose another link name, or open that form from Forms.`;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
  return null;
}

function start(h: Handoff): void {
  handOff(h);
  void router.push({ name: "form-edit", params: { form: h.def.id } });
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}

async function draft(): Promise<void> {
  error.value = ""; from.value = "draft";
  const file = pdf.value?.files?.[0] ?? null;
  if (!brief.value.trim() && !file) { error.value = "Describe the survey, paste the questionnaire, or attach a PDF."; return; }
  if (file && file.size > 3 * 1024 * 1024) { error.value = "That PDF is over 3 MB. Paste the questionnaire text instead."; return; }
  busy.value = "draft";
  try {
    const v = await freeId();
    if (!v) return;
    const data = file ? await readBase64(file) : null;
    const r = await postJson<AiDraftReply>("/api/ai/draft", { id: v, mode: mode.value, brief: brief.value, pdf: data });
    start({
      def: r.definition, notes: normNotes(r.notes), problems: { errors: r.errors, warnings: r.warnings },
      message: { text: "Draft ready. Read the AI comments beside the questions, edit anything, then save.", kind: "ok" },
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = ""; }
}

async function sample(): Promise<void> {
  error.value = ""; from.value = "starts";
  if (!linkId.value) id.value = "ref-fmkk-sample";
  busy.value = "sample";
  try {
    const v = await freeId();
    if (!v) return;
    const { default: text } = await import("@shared/samples/ref-fmkk-sample.json?raw");
    const def = JSON.parse(text) as FormDefinition;
    def.id = v;
    start({ def, notes: [], problems: null, message: { text: "The sample form is ready to change. Save it to keep it in Studio.", kind: "ok" } });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = ""; }
}

async function blank(): Promise<void> {
  error.value = ""; from.value = "starts";
  busy.value = "blank";
  try {
    const v = await freeId();
    if (!v) return;
    start({ def: blankForm(v, mode.value), notes: [], problems: null, message: { text: "Started blank. Add a title and your questions, then save.", kind: "ok" } });
  } finally { busy.value = ""; }
}

function resume(k: Kept): void { void router.push({ name: "form-edit", params: { form: k.def.id } }); }
async function discard(k: Kept): Promise<void> {
  const yes = await confirmDialog({ title: `Discard “${nameOf(k)}”?`, body: "This form was never saved to Studio, so this removes the only copy.", ok: "Discard form", danger: true });
  if (!yes) return;
  forget(k.def.id);
  refresh();
}

onMounted(async () => {
  refresh();
  await nextTick();
  idBox.value?.focus();
  // "Draft with AI" from Home: bring the brief into view; the link name still comes first.
  if ("ai" in route.query) document.getElementById(ids.brief)?.closest(".panel, section, .field")?.scrollIntoView({ block: "center" });
  runTour("new-form", [
    { target: () => idBox.value?.closest(".field") ?? null, title: "Name the link", text: "A short name like “radio-listeners-2027”. It becomes the end of the form's web address, so it can't be changed later." },
    { target: () => document.getElementById(ids.mode)?.closest(".field") ?? null, title: "Who fills it in", text: "Interviewer-led forms are read out by enumerators who sign in with a code. Self-completed forms are filled in by people on their own phones. Both: anyone with the link can answer, and enumerators can sign in with a code to interview people." },
    { target: () => document.getElementById(ids.brief)?.closest(".field") ?? null, title: "Let AI do the first draft", text: "Describe the survey or paste your questionnaire. AI drafts the questions and leaves short comments where it made a choice. You check and edit everything before anyone sees it." },
    { target: ".newform .starts", title: "Or start blank", text: "Prefer to write it yourself? Start blank and add questions one by one, or start from the sample to see a finished form." },
  ], { label: "New form guide" });
});
</script>

<template>
  <div class="newform">
    <PageIntro title="New form" lead="Name the link and say who fills it in. Then let AI draft the questions, or write them yourself." guide="first-form" />

    <section v-if="unsaved.length" class="panel resume">
      <h2>{{ unsaved.length === 1 ? "Unsaved form on this device" : "Unsaved forms on this device" }}</h2>
      <div v-for="k in unsaved" :key="k.def.id" class="resumerow">
        <div>
          <strong>{{ nameOf(k) }}</strong>
          <p class="hint">/s/{{ k.def.id }} · {{ qcount(k) }} · last changed {{ when(k.savedAt) }}</p>
        </div>
        <div class="row">
          <button type="button" class="button small" @click="resume(k)">Continue</button>
          <button type="button" class="link danger" @click="discard(k)">Discard</button>
        </div>
      </div>
    </section>

    <section class="panel">
      <h2>The form</h2>
      <div class="field">
        <label :for="ids.id">Link name</label>
        <p class="hint">Short and can't be changed later. It becomes the end of the form's web address.</p>
        <input :id="ids.id" ref="idBox" v-model="id" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="e.g. ref-fmkk-2027">
      </div>
      <div class="field">
        <label :for="ids.mode">Who fills it in</label>
        <select :id="ids.mode" v-model="mode" :aria-describedby="`${ids.mode}-hint`">
          <option v-for="m in MODE_CHOICES" :key="m.value" :value="m.value">{{ m.short }}</option>
        </select>
        <p :id="`${ids.mode}-hint`" class="hint">{{ modeHint }}</p>
        <RouterLink class="how" :to="{ name: 'guide', params: { guide: 'who-answers' } }">How who answers works</RouterLink>
      </div>
    </section>

    <section class="panel">
      <h2>Draft it with AI</h2>
      <div class="field">
        <label :for="ids.brief">What is the survey?</label>
        <p class="hint">A short description, or the full questionnaire pasted in. AI keeps existing questions and flags problems rather than rewriting them.</p>
        <textarea :id="ids.brief" v-model="brief" rows="8" placeholder="Describe the survey, or paste the questionnaire text here." />
      </div>
      <div class="field">
        <label :for="ids.pdf">Or attach the questionnaire as a PDF</label>
        <input :id="ids.pdf" ref="pdf" type="file" accept="application/pdf">
      </div>
      <ErrorLine v-if="from === 'draft'" :error="error" />
      <BusyButton class="button" :busy="busy === 'draft'" :disabled="busy !== ''" label="Draft the form with AI" busy-label="Drafting… this takes about a minute" @click="draft" />
    </section>

    <section class="panel starts">
      <h2>Or write it yourself</h2>
      <p class="hint">Start blank and add questions one by one, or start from the sample listener survey (interviewer-led) and change it.</p>
      <ErrorLine v-if="from !== 'draft'" :error="error" />
      <div class="actions-row">
        <BusyButton class="button outline" :busy="busy === 'blank'" :disabled="busy !== ''" label="Start blank" busy-label="Starting…" @click="blank" />
        <BusyButton class="button outline" :busy="busy === 'sample'" :disabled="busy !== ''" label="Start from the sample" busy-label="Loading the sample…" @click="sample" />
      </div>
    </section>

  </div>
</template>

<style scoped>
.newform { display: grid; gap: 16px; max-width: 720px; }
.newform .panel h2 { margin-top: 0; }
</style>
