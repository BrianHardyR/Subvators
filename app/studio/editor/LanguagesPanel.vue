<script setup lang="ts">
// The form's languages: pick one to edit its texts, add one drafted by AI, check or remove a translation.
import { computed, ref } from "vue";
import type { FormDefinition } from "@shared/form.js";
import type { AiTranslateReply } from "@shared/api/ai.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog, promptDialog } from "@/lib/dialog.js";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import BusyButton from "./BusyButton.vue";
import { LANGUAGES } from "./constants.js";
import { removeLanguage } from "./model.js";
import { useEditor } from "./state.js";

const ed = useEditor();
const def = computed<FormDefinition>(() => ed.st.def);
const pick = ref("");
const busy = ref(false);
const error = ref("");

const needsCheck = (l: string): boolean => (def.value.needsCheck ?? []).includes(l);
const addable = computed(() => LANGUAGES.filter(([code]) => !def.value.languages.includes(code)));

function markChecked(l: string): void {
  const rest = (def.value.needsCheck ?? []).filter((x) => x !== l);
  if (rest.length) def.value.needsCheck = rest; else delete def.value.needsCheck;
  ed.changed();
}

async function remove(l: string): Promise<void> {
  const name = ed.name(l);
  const yes = await confirmDialog({ title: `Remove ${name}?`, body: `All the ${name} texts in this form are removed. The other languages stay.`, ok: `Remove ${name}`, danger: true });
  if (!yes) return;
  removeLanguage(def.value, l);
  ed.st.lang = ed.main.value;
  ed.changed();
}

async function translate(): Promise<void> {
  error.value = "";
  let code = pick.value, name = ed.name(code);
  if (!code) { error.value = "Choose a language first."; return; }
  if (code === "other") {
    const typed = await promptDialog({
      title: "Another language", body: "Which language should the AI draft?", ok: "Draft translation",
      fields: [{ label: "Language name", placeholder: "e.g. Lugbara" }, { label: "Language code", placeholder: "e.g. lgg", hint: "2 or 3 letters (ISO 639). Look it up if unsure." }],
    });
    if (!typed) return;
    code = (typed[1] ?? "").trim().toLowerCase();
    if (!/^[a-z]{2,3}$/.test(code)) { error.value = "The language code should be 2 or 3 letters, like 'lgg'."; return; }
    if (def.value.languages.includes(code)) { error.value = "This form already has that language."; return; }
    name = (typed[0] ?? "").trim() || code;
  }
  busy.value = true;
  try {
    const r = await postJson<AiTranslateReply>("/api/ai/translate", { definition: def.value, language: code, languageName: name });
    r.definition.languageNames = { ...(def.value.languageNames ?? {}), ...(r.definition.languageNames ?? {}), [code]: name };
    ed.st.def = r.definition;
    ed.st.lang = code;
    pick.value = "";
    ed.changed();
    if (r.missing) ed.say(`${r.missing} texts weren't translated; fill them in by hand.`, "bad");
    else ed.say(`${name} drafted. Check every text below.`, "ok");
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally { busy.value = false; }
}
</script>

<template>
  <section class="panel langs">
    <h2>Languages</h2>
    <p class="hint">Choose a language to edit its texts.</p>
    <div class="chips" role="radiogroup" aria-label="Language you are editing">
      <button v-for="(l, i) in def.languages" :key="l" type="button" class="chip" role="radio" :aria-checked="ed.st.lang === l" @click="ed.st.lang = l">
        <span>{{ ed.name(l) }}{{ i === 0 ? " (main)" : "" }}</span>
        <small v-if="needsCheck(l)">needs check</small>
      </button>
    </div>

    <template v-if="ed.other.value">
      <p v-if="needsCheck(ed.st.lang)" class="note">These {{ ed.name(ed.st.lang) }} texts were drafted by AI. A fluent speaker should read every one and correct it, then mark the language as checked. The form can't be published until then, unless you override.</p>
      <div class="row">
        <button v-if="needsCheck(ed.st.lang)" type="button" class="button" @click="markChecked(ed.st.lang)">Mark {{ ed.name(ed.st.lang) }} as checked</button>
        <button type="button" class="link danger" @click="remove(ed.st.lang)">Remove {{ ed.name(ed.st.lang) }}</button>
      </div>
    </template>
    <template v-else>
      <div class="row">
        <select v-model="pick" aria-label="Add a language" :disabled="busy">
          <option value="">Add a language…</option>
          <option v-for="[code, name] in addable" :key="code" :value="code">{{ name }}</option>
          <option value="other">Another language…</option>
        </select>
        <BusyButton class="button outline" :busy="busy" label="Draft translation with AI" busy-label="Translating… about a minute" @click="translate" />
      </div>
      <ErrorLine :error="error" />
    </template>
  </section>
</template>

<style scoped>
.langs .row select { width: auto; max-width: 100%; }
</style>
