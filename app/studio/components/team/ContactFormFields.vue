<script setup lang="ts">
// Web settings › Contact form: whether the contact page (/contact) shows the form, its words, which questions it asks (and
// which must be answered), the kinds of enquiry to choose from, and how long "Not a fit" enquiries are kept.
// Edits the settings object it is given in place; the page checks and saves it (shared/web-settings.ts).
import { RouterLink } from "vue-router";
import SwitchRow from "@/studio/components/SwitchRow.vue";
import { CONTACT_FIELDS, KEEP_CHOICES, MAX_CONSENT, MAX_HEADING, MAX_LABEL, MAX_TEXT, MAX_TYPES, typeIdFor, type ContactFieldId, type ContactFormSettings } from "@shared/web-settings.js";

const props = defineProps<{ cf: ContactFormSettings; problem: (field: string) => string | null }>();

function addType(): void {
  if (props.cf.types.length >= MAX_TYPES) return;
  props.cf.types.push({ id: "", label: "" });
}
/** A new kind gets its id from its first words, once; renaming it later keeps the id. */
function named(i: number): void {
  const t = props.cf.types[i];
  if (t && !t.id && t.label.trim()) t.id = typeIdFor(t.label, props.cf.types.map((x) => x.id));
}
const removeType = (i: number): void => { props.cf.types.splice(i, 1); };
/** A hidden question can't be required. */
function shownChanged(id: ContactFieldId): void { const f = props.cf.fields[id]; if (!f.shown) f.required = false; }
const keepWords = (m: number): string => (m % 12 === 0 ? `${m / 12} year${m === 12 ? "" : "s"}` : `${m} months`);
</script>

<template>
  <section class="panel group" aria-labelledby="ws-form">
    <h2 id="ws-form">Contact form</h2>
    <p class="hint">A short form on the website's own contact page (subvators.org/contact); buttons set to “The contact page” lead there. Messages arrive in Team › Enquiries; nobody is emailed. <RouterLink :to="{ name: 'guide', params: { guide: 'contact-form' } }">How this works</RouterLink></p>
    <ul class="list">
      <SwitchRow title="Show the contact form" :sub="cf.enabled ? 'On: the contact page shows the form, and the footer’s button goes there' : 'Off: the contact page shows the contact email and social links, and the footer’s button writes an email'" :on="cf.enabled" @toggle="cf.enabled = !cf.enabled" />
    </ul>

    <div class="field">
      <label for="cf-heading">Heading of the contact page</label>
      <input id="cf-heading" v-model="cf.heading" type="text" :maxlength="MAX_HEADING + 10" :aria-invalid="problem('contactForm.heading') ? 'true' : undefined">
      <p v-if="problem('contactForm.heading')" class="error">{{ problem("contactForm.heading") }}</p>
    </div>
    <div class="field">
      <label for="cf-intro">Introduction (optional)</label>
      <textarea id="cf-intro" v-model="cf.intro" rows="2" :maxlength="MAX_TEXT + 10" :aria-invalid="problem('contactForm.intro') ? 'true' : undefined" />
      <p v-if="problem('contactForm.intro')" class="error">{{ problem("contactForm.intro") }}</p>
    </div>

    <fieldset class="item">
      <legend>Questions</legend>
      <p class="hint">Name and email are always asked. Questions people may skip say “optional” on the website.</p>
      <div v-for="f in CONTACT_FIELDS" :key="f.id" class="question">
        <div class="field">
          <label :for="`cf-q-${f.id}`">{{ f.what }}: words on the website</label>
          <input :id="`cf-q-${f.id}`" v-model="cf.fields[f.id].label" type="text" :maxlength="MAX_LABEL + 10" :aria-invalid="problem(`contactForm.fields.${f.id}.label`) ? 'true' : undefined">
          <p v-if="problem(`contactForm.fields.${f.id}.label`)" class="error">{{ problem(`contactForm.fields.${f.id}.label`) }}</p>
        </div>
        <p v-if="f.fixed" class="hint">Always shown, always required.</p>
        <div v-else class="ticks">
          <label class="tick"><input v-model="cf.fields[f.id].shown" type="checkbox" @change="shownChanged(f.id)"> Show</label>
          <label class="tick"><input v-model="cf.fields[f.id].required" type="checkbox" :disabled="!cf.fields[f.id].shown"> Required</label>
        </div>
      </div>
    </fieldset>

    <fieldset class="item">
      <legend>Kinds of enquiry</legend>
      <p class="hint">What people choose under “{{ cf.fields.type.label }}”{{ cf.fields.type.shown ? "" : " (hidden now)" }}. Up to {{ MAX_TYPES }}. Renaming one keeps the enquiries already sent under it.</p>
      <p v-if="problem('contactForm.types')" class="error">{{ problem("contactForm.types") }}</p>
      <div v-for="(t, i) in cf.types" :key="t.id || `new-${i}`" class="kind">
        <div class="field">
          <label :for="`cf-type-${i}`">Kind {{ i + 1 }}</label>
          <input :id="`cf-type-${i}`" v-model="t.label" type="text" :maxlength="MAX_LABEL + 10" :aria-invalid="problem(`contactForm.types.${i}.label`) ? 'true' : undefined" @blur="named(i)">
          <p v-if="problem(`contactForm.types.${i}.label`)" class="error">{{ problem(`contactForm.types.${i}.label`) }}</p>
        </div>
        <button class="link danger" type="button" @click="removeType(i)">Remove kind {{ i + 1 }}</button>
      </div>
      <button v-if="cf.types.length < MAX_TYPES" class="button small outline add" type="button" @click="addType">Add a kind</button>
    </fieldset>

    <div class="field">
      <label for="cf-consent">Consent box</label>
      <input id="cf-consent" v-model="cf.consent" type="text" :maxlength="MAX_CONSENT + 10" :aria-invalid="problem('contactForm.consent') ? 'true' : undefined">
      <p v-if="problem('contactForm.consent')" class="error">{{ problem("contactForm.consent") }}</p>
      <p class="hint">People must tick it to send.</p>
    </div>
    <div class="field">
      <label for="cf-submit">Words on the send button</label>
      <input id="cf-submit" v-model="cf.submitLabel" type="text" :maxlength="MAX_LABEL + 10" :aria-invalid="problem('contactForm.submitLabel') ? 'true' : undefined">
      <p v-if="problem('contactForm.submitLabel')" class="error">{{ problem("contactForm.submitLabel") }}</p>
    </div>
    <div class="field">
      <label for="cf-thanks">Thank-you message</label>
      <textarea id="cf-thanks" v-model="cf.thanks" rows="2" :maxlength="MAX_TEXT + 10" :aria-invalid="problem('contactForm.thanks') ? 'true' : undefined" />
      <p v-if="problem('contactForm.thanks')" class="error">{{ problem("contactForm.thanks") }}</p>
      <p class="hint">Shown in place of the form once a message is sent.</p>
    </div>
    <div class="field">
      <label for="cf-keep">Keep “Not a fit” enquiries for</label>
      <select id="cf-keep" v-model="cf.keepNotAFitMonths">
        <option v-for="m in KEEP_CHOICES" :key="m" :value="m">{{ keepWords(m) }} after they are marked</option>
        <option :value="null">Until someone deletes them</option>
      </select>
      <p v-if="problem('contactForm.keepNotAFitMonths')" class="error">{{ problem("contactForm.keepNotAFitMonths") }}</p>
      <p class="hint">Deleted with their notes, once a day. Other enquiries are kept until someone deletes them.</p>
    </div>
  </section>
</template>

<style scoped>
.group { display: grid; gap: 14px; }
.group h2 { margin: 0; }
.group > .hint { margin-top: -6px; }
.group > .list { margin: 0; }
.field { display: grid; gap: 6px; margin: 0; }
.field .error, .field .hint { font-size: 14px; margin: 0; }
.item { display: grid; gap: 10px; margin: 0; padding: 14px 0 0; border: 0; border-top: 1px solid var(--line); min-width: 0; }
.item legend { float: left; width: 100%; padding: 0; font-weight: 600; font-size: 16px; }
.item > .hint { margin: -6px 0 0; }
.item > .error { margin: 0; }
.question, .kind { display: grid; gap: 6px; padding-bottom: 10px; border-bottom: 1px dashed var(--line); }
.question .hint { margin: 0; font-size: 14px; }
.ticks { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.tick { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; font-weight: 400; cursor: pointer; }
.tick input { width: 22px; height: 22px; margin: 0; }
.kind .link.danger { justify-self: start; min-height: 44px; }
.add { justify-self: start; }
</style>
