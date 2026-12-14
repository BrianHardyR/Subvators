<script setup lang="ts">
// The editor's page once the form is open: header, AI comments, languages, details, questions,
// adding a question, what to check, and the save bar.
import { computed, onMounted, useId } from "vue";
import { RouterLink } from "vue-router";
import HowLink from "@/studio/components/HowLink.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import { useTour } from "@/studio/help/tours.js";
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

// The editor's tour shows by itself on a first visit; "How this works" shows it again.
const startTour = useTour();
onMounted(() => { setTimeout(() => startTour("editor"), 0); });
</script>

<template>
  <div class="editor">
    <PageIntro :title="title" :lead="where" tour="editor" />

    <CommentsBar />
    <LanguagesPanel />

    <CommentRow :qid="null">
      <section class="panel" data-tour="details">
        <h2>{{ ed.other.value ? `Form details in ${ed.name(st.lang)}` : "Form details" }}</h2>
        <TextField v-model="st.def.title" label="Title" />
        <TextField :model-value="st.def.intro" label="Introduction (optional)" multiline @update:model-value="st.def.intro = $event" />
        <div v-if="!ed.other.value" class="field" data-tour="mode">
          <label :for="modeId">Who fills it in</label>
          <select :id="modeId" :value="st.def.mode" @change="setMode">
            <option v-for="m in MODE_CHOICES" :key="m.value" :value="m.value">{{ m.short }}</option>
          </select>
          <HowLink tour="who-answers" label="How who answers works" />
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
