<script setup lang="ts">
// One question: its words, type of answer, answers, rules and short name. In a translation, only its texts.
import { computed, nextTick, ref, useId } from "vue";
import type { Question, QuestionType } from "@shared/form.js";
import { confirmDialog } from "@/lib/dialog.js";
import CheckBox from "./CheckBox.vue";
import OptionsList from "./OptionsList.vue";
import RatingFields from "./RatingFields.vue";
import ShowIfField from "./ShowIfField.vue";
import TextField from "./TextField.vue";
import { TYPE_LABELS, TYPE_ORDER, hasOptions } from "./constants.js";
import { answersOf, cantMove, changeType, copyOf, hasText, renameQuestion, roleChoices } from "./model.js";
import { useEditor } from "./state.js";

const props = defineProps<{ q: Question; i: number }>();
const ed = useEditor();
const card = ref<HTMLElement | null>(null);
const ids = { type: useId(), role: useId(), min: useId(), max: useId(), qid: useId() };
const qs = computed(() => ed.st.def.questions);
// Open at first when it holds something; after that, as the person leaves it.
const moreOpen = Boolean((props.q.showIf || hasText(props.q.note) || props.q.endIf) && props.q.type !== "consent");

function move(by: -1 | 1): void {
  const why = cantMove(ed.st.def, props.i, by);
  if (why) { ed.say(why, "bad"); return; }
  const list = qs.value, [q] = list.splice(props.i, 1);
  if (q) list.splice(props.i + by, 0, q);
  ed.changed();
}

async function duplicate(): Promise<void> {
  const copy = copyOf(ed.st.def, props.i);
  if (!copy) return;
  qs.value.splice(props.i + 1, 0, copy);
  ed.changed();
  ed.say(`Copied as Q${props.i + 2}. Change what's different.`, "ok");
  await nextTick();
  const next = card.value?.closest(".crow")?.nextElementSibling?.querySelector<HTMLElement>(".qcard");
  next?.scrollIntoView({ block: "center", behavior: "smooth" });
  next?.querySelector("textarea")?.focus({ preventScroll: true });
}

async function remove(): Promise<void> {
  const q = props.q, main = ed.main.value;
  const users = qs.value.filter((x) => x.showIf && Object.keys(x.showIf)[0] === q.id);
  const words = q.text[main] ? `“${q.text[main]}”\n\n` : "";
  const after = users.length
    ? `${users.length}${users.length === 1 ? " later question is" : " later questions are"} only shown based on this one; that condition will be removed.`
    : "You can't undo this, other than by not saving.";
  if (!(await confirmDialog({ title: `Delete question ${props.i + 1}?`, body: words + after, ok: "Delete question", danger: true }))) return;
  for (const x of users) delete x.showIf;
  const at = qs.value.indexOf(q);
  if (at >= 0) qs.value.splice(at, 1);
  ed.changed();
}

function setType(e: Event): void {
  props.q.type = (e.target as HTMLSelectElement).value as QuestionType;
  changeType(props.q);
  ed.changed();
}
function setRole(e: Event): void {
  const v = (e.target as HTMLSelectElement).value;
  if (v === "__self") props.q.role = props.q.id; else if (v) props.q.role = v; else delete props.q.role;
  ed.changed();
}
function setNumber(which: "min" | "max", e: Event): void {
  const v = (e.target as HTMLInputElement).value;
  if (v === "") delete props.q[which]; else props.q[which] = Number(v);
  ed.changed();
}
function toggleEnd(answer: string, on: boolean): void {
  const list = (props.q.endIf ?? []).filter((x) => x !== answer);
  if (on) list.push(answer);
  if (list.length) props.q.endIf = list; else delete props.q.endIf;
}
function rename(e: Event): void {
  const input = e.target as HTMLInputElement;
  renameQuestion(ed.st.def, props.q, input.value, ed.st.notes);
  input.value = props.q.id;
  ed.changed();
}
const setFlag = (key: "required" | "other", on: boolean): void => { if (on) props.q[key] = true; else delete props.q[key]; };
</script>

<template>
  <article ref="card" class="qcard">
    <div class="qhead">
      <strong>Q{{ i + 1 }}</strong>
      <span class="qid">{{ q.id }} · {{ TYPE_LABELS[q.type] }}</span>
      <div v-if="!ed.other.value" class="qtools">
        <button type="button" class="link" :aria-label="`Move question ${i + 1} up`" :disabled="i === 0" @click="move(-1)">Up</button>
        <button type="button" class="link" :aria-label="`Move question ${i + 1} down`" :disabled="i === qs.length - 1" @click="move(1)">Down</button>
        <button type="button" class="link" :aria-label="`Duplicate question ${i + 1}`" @click="duplicate">Duplicate</button>
        <button type="button" class="link danger" :aria-label="`Delete question ${i + 1}`" @click="remove">Delete</button>
      </div>
    </div>
    <TextField v-model="q.text" label="Question" multiline />

    <template v-if="ed.other.value">
      <TextField v-if="hasText(q.note)" v-model="q.note" label="Note for the enumerator" />
      <OptionsList v-if="hasOptions(q)" :q="q" />
      <RatingFields v-if="q.type === 'score' && (hasText(q.lowLabel) || hasText(q.highLabel))" :q="q" />
    </template>
    <template v-else>
      <div class="grid2">
        <div class="field">
          <label :for="ids.type">Type of answer</label>
          <select :id="ids.type" :value="q.type" @change="setType">
            <option v-for="t in TYPE_ORDER" :key="t" :value="t">{{ TYPE_LABELS[t] }}</option>
          </select>
        </div>
        <div class="field">
          <label :for="ids.role">Standard respondent detail</label>
          <select :id="ids.role" :value="q.role ?? ''" @change="setRole">
            <option v-for="[value, label] in roleChoices(ed.st.def, q)" :key="value" :value="value">{{ label }}</option>
          </select>
        </div>
      </div>

      <OptionsList v-if="hasOptions(q)" :q="q" />
      <RatingFields v-if="q.type === 'score'" :q="q" />

      <div class="checksrow">
        <CheckBox label="Required" :checked="Boolean(q.required)" @change="setFlag('required', $event)" />
        <CheckBox v-if="q.type === 'one' || q.type === 'many'" label="Add “Other, please specify”" :checked="Boolean(q.other)" @change="setFlag('other', $event)" />
      </div>

      <div v-if="q.type === 'number'" class="grid2">
        <div class="field"><label :for="ids.min">Lowest allowed</label><input :id="ids.min" type="number" :value="q.min ?? ''" @input="setNumber('min', $event)"></div>
        <div class="field"><label :for="ids.max">Highest allowed</label><input :id="ids.max" type="number" :value="q.max ?? ''" @input="setNumber('max', $event)"></div>
      </div>

      <details class="more" :open="moreOpen">
        <summary>More: note, when to show it, short name</summary>
        <TextField v-model="q.note" label="Note for the enumerator (optional)" />
        <ShowIfField :q="q" :i="i" />
        <div v-if="q.type === 'consent' || q.type === 'one' || q.type === 'scale'" class="checksrow">
          <p class="label">End the interview if the answer is</p>
          <CheckBox v-for="a in answersOf(ed.st.def, q)" :key="a.id" :label="a.label" :checked="(q.endIf ?? []).includes(a.id)" @change="toggleEnd(a.id, $event)" />
        </div>
        <div class="field">
          <label :for="ids.qid">Short name</label>
          <p class="hint">Labels this question in results and downloads, for example “age_group”. Change it before answers come in.</p>
          <input :id="ids.qid" type="text" :value="q.id" autocapitalize="none" spellcheck="false" @change="rename">
        </div>
      </details>
    </template>
  </article>
</template>
