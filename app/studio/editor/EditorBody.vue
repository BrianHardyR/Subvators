<script setup lang="ts">
// The editor's page once the form is open: header, AI comments, languages, details, questions,
// adding a question, what to check, and the save bar.
import { computed, onMounted, useId } from "vue";
import { RouterLink } from "vue-router";
import { runTour } from "@/lib/tour.js";
import AddQuestion from "./AddQuestion.vue";
import BusyButton from "./BusyButton.vue";
import CommentRow from "./CommentRow.vue";
import CommentsBar from "./CommentsBar.vue";
import LanguagesPanel from "./LanguagesPanel.vue";
import ProblemsPanel from "./ProblemsPanel.vue";
import QuestionCard from "./QuestionCard.vue";
import TextField from "./TextField.vue";
import { MODE_CHOICES } from "./constants.js";
import { keyOf } from "./model.js";
import { provideEditor, type Editor } from "./state.js";
import type { Mode } from "@shared/form.js";

const props = defineProps<{ ed: Editor }>();
provideEditor(props.ed);
const st = props.ed.st;
const modeId = useId();

const title = computed(() => st.def.title[props.ed.main.value] || st.def.id);
const where = computed(() => {
  const link = `${location.host}/s/${st.def.id}`;
  if (!st.version) return `${link} · not saved yet`;
  return `${link} · version ${st.version}${st.status === "published" ? " (live; saving makes a new draft version)" : " (draft)"}`;
});
const preview = computed(() => `/s/${encodeURIComponent(st.def.id)}?preview=${st.version ?? ""}`);

function setMode(e: Event): void {
  st.def.mode = (e.target as HTMLSelectElement).value as Mode;
  props.ed.changed();
}

onMounted(() => {
  setTimeout(() => runTour("editor", [
    { target: ".editor .cbar", title: "AI comments", text: "Where AI made a choice or spotted a problem, it leaves a short comment beside that question. Resolve each one once you've read it." },
    { target: ".editor .questions .qcard", title: "Questions", text: "Change the wording, answer options and whether a question is required. Use Up and Down to reorder. Under “More” you can show a question only to people it applies to." },
    { target: ".editor .addq", title: "Add a question", text: "Describe the question in a few words and let AI write it, or add a blank one." },
    { target: ".editor .bar", title: "Save, then test", text: "Save your work as a draft and try it on your own phone. When it's ready, publish it from the form's Publishing page. Changing a live form saves a new version, so answers already collected stay matched to the questions people saw." },
  ], { label: "Editor guide" }), 0);
});
</script>

<template>
  <div class="editor">
    <h1>{{ title }}</h1>
    <p class="lead">{{ where }}</p>
    <RouterLink class="how" :to="{ name: 'guide', params: { guide: 'writing-questions' } }">How this works</RouterLink>

    <CommentsBar />
    <LanguagesPanel />

    <CommentRow :qid="null">
      <section class="panel">
        <h2>{{ ed.other.value ? `Form details in ${ed.name(st.lang)}` : "Form details" }}</h2>
        <TextField v-model="st.def.title" label="Title" />
        <TextField :model-value="st.def.intro" label="Introduction (optional)" multiline @update:model-value="st.def.intro = $event" />
        <div v-if="!ed.other.value" class="field">
          <label :for="modeId">Who fills it in</label>
          <select :id="modeId" :value="st.def.mode" @change="setMode">
            <option v-for="m in MODE_CHOICES" :key="m.value" :value="m.value">{{ m.short }}</option>
          </select>
          <RouterLink class="how" :to="{ name: 'guide', params: { guide: 'who-answers' } }">How who answers works</RouterLink>
        </div>
      </section>
    </CommentRow>

    <section class="questions">
      <h2>{{ st.def.questions.length }} {{ st.def.questions.length === 1 ? "question" : "questions" }}</h2>
      <CommentRow v-for="(q, i) in st.def.questions" :key="keyOf(q)" :qid="q.id">
        <QuestionCard :q="q" :i="i" />
      </CommentRow>
    </section>

    <AddQuestion v-if="!ed.other.value" />
    <ProblemsPanel />

    <div class="bar">
      <div class="actions-row inline">
        <BusyButton class="button" :busy="st.saving" label="Save draft" busy-label="Saving…" @click="ed.save()" />
        <template v-if="st.version && !st.dirty">
          <a class="button outline" :href="preview" target="_blank" rel="noopener" aria-label="Test on this phone">Test<span class="long"> on this phone</span></a>
          <RouterLink class="button outline" :to="{ name: 'form-publishing', params: { form: st.def.id } }" aria-label="Go to Publishing"><span class="long">Go to </span>Publishing</RouterLink>
        </template>
      </div>
      <p class="ed-status" :class="st.message.kind" role="status">{{ st.message.text }}</p>
    </div>
  </div>
</template>

<style scoped>
.bar .actions-row { flex-basis: 100%; }
.bar .actions-row > .button { gap: 0; }
/* Flex drops the spaces at the joins; keep them. */
.bar a.button .long { white-space: pre; }
</style>
