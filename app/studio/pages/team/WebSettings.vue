<script setup lang="ts">
// Web settings: the public website's buttons, contact email, social links, footer links and contact form (the
// "website" scope). Saved settings show on the homepage and the contact page within about 5 minutes (their CDN
// copies; see api/_lib/website.ts).
// The rules for each field are shared with the server (checkWebSettings), so problems show beside the field.
import { computed, reactive, ref, watch } from "vue";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import TargetField from "@/studio/components/team/TargetField.vue";
import ContactFormFields from "@/studio/components/team/ContactFormFields.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { ApiError } from "@/lib/api.js";
import { alertDialog } from "@/lib/dialog.js";
import { when } from "@/lib/format.js";
import { checkWebSettings, socialLinks, typeIdFor, CONTACT_FIELDS, DEFAULT_WEB_SETTINGS, MAX_FOOTER_LINKS, MAX_LABEL, SOCIALS, type WebProblem, type WebSettings } from "@shared/web-settings.js";
import type { WebSettingsReply, WebSettingsSaved } from "@shared/api/website.js";

const reply = useApi<WebSettingsReply>(keys.website, "/api/website/settings");
const save = useSend<WebSettingsSaved, { settings: WebSettings }>("/api/website/settings");

const copy = (s: WebSettings): WebSettings => JSON.parse(JSON.stringify(s)) as WebSettings;
const form = reactive<WebSettings>(copy(DEFAULT_WEB_SETTINGS));
const loaded = ref("");
const dirty = computed(() => loaded.value !== "" && JSON.stringify(form) !== loaded.value);
/** Someone else saved while this page had unsaved changes. */
const newer = ref<WebSettings | null>(null);
const tried = ref(false);
const failure = ref<unknown>(null);
const serverProblems = ref<WebProblem[]>([]);

function load(s: WebSettings): void {
  Object.assign(form, copy(s));
  loaded.value = JSON.stringify(form);
  newer.value = null;
}
watch(() => reply.data.value?.settings, (s) => {
  if (!s) return;
  if (dirty.value && JSON.stringify(s) !== loaded.value) newer.value = s;
  else load(s);
}, { immediate: true });

const check = computed(() => checkWebSettings(form));
const problems = computed<WebProblem[]>(() => (check.value.ok ? [] : check.value.problems));
/** Shown under the form while a save was tried and something still needs fixing. */
const stillWrong = computed(() => (tried.value && problems.value.length ? "Check the fields marked above, then save again." : null));
/** The problem to show beside a field: after the first try to save, or the server's. */
const problem = (field: string): string | null =>
  (tried.value ? problems.value.find((p) => p.field === field)?.message : undefined) ?? serverProblems.value.find((p) => p.field === field)?.message ?? null;

async function submit(): Promise<void> {
  failure.value = null;
  serverProblems.value = [];
  tried.value = true;
  // A kind typed and saved straight away (Enter) gets its id now.
  for (const t of form.contactForm.types) if (!t.id && t.label.trim()) t.id = typeIdFor(t.label, form.contactForm.types.map((x) => x.id));
  if (!check.value.ok) return;
  try {
    const saved = await save.mutateAsync({ settings: check.value.settings });
    load(saved.settings);
    tried.value = false;
    await alertDialog({ title: "Web settings saved", body: "The website shows them within about 5 minutes." });
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.data.problems)) serverProblems.value = e.data.problems as WebProblem[];
    failure.value = e;
  }
}

function addLink(): void {
  if (form.footerLinks.length < MAX_FOOTER_LINKS) form.footerLinks.push({ label: "", url: "https://" });
}
const removeLink = (i: number): void => { form.footerLinks.splice(i, 1); };

const BUTTONS = [
  { key: "headerButton", title: "Header button", hint: "At the right of the menu, on every screen size and on the contact page too." },
  { key: "heroPrimary", title: "First button", hint: "The filled button at the top of the page." },
  { key: "heroSecondary", title: "Second button", hint: "The outlined button beside it." },
] as const;

const preview = computed(() => ({ links: [...form.footerLinks.filter((l) => l.label), ...socialLinks(form)] }));
const previewFields = computed(() => CONTACT_FIELDS.filter((f) => form.contactForm.fields[f.id].shown).map((f) => ({ id: f.id, ...form.contactForm.fields[f.id] })));
const savedLine = computed(() => {
  const d = reply.data.value;
  return d?.updatedAt ? `Last saved ${when(d.updatedAt)}${d.updatedBy ? ` by ${d.updatedBy}` : ""}.` : "Not changed yet: the website shows its original buttons and links.";
});

usePage(() => ({ title: "Web settings", back: { to: { name: "team" }, label: "Team" }, action: { label: "Save", run: () => { void submit(); }, busy: save.isPending.value } }));
</script>

<template>
  <PageIntro title="Web settings" lead="The buttons, contact email, links and contact form on the public website." tour="web-settings">
    <p class="live">
      <a class="button small outline" href="/" target="_blank" rel="noopener">View the website</a>
      <a class="button small outline" href="/contact" target="_blank" rel="noopener">View the contact page</a>
      <span class="hint">Changes show on the website within about 5 minutes.</span>
    </p>
  </PageIntro>
  <QueryState :loading="reply.isPending.value" :error="reply.error.value" label="Loading the web settings…" @retry="reply.refetch()">
    <form class="web" novalidate @submit.prevent="submit()">
      <p v-if="newer" class="panel note" role="status">
        Someone else saved web settings while you were editing. Saving now replaces their changes.
        <button class="link" type="button" @click="load(newer)">Show their settings instead</button>
      </p>

      <section class="panel group" aria-labelledby="ws-buttons">
        <h2 id="ws-buttons">Buttons</h2>
        <fieldset v-for="b in BUTTONS" :key="b.key" class="item">
          <legend>{{ b.title }}</legend>
          <p class="hint">{{ b.hint }}</p>
          <div class="field">
            <label :for="`ws-${b.key}-label`">Words on the button</label>
            <input
              :id="`ws-${b.key}-label`" v-model="form[b.key].label" type="text" :maxlength="MAX_LABEL + 10"
              :aria-invalid="problem(`${b.key}.label`) ? 'true' : undefined"
            >
            <p v-if="problem(`${b.key}.label`)" class="error">{{ problem(`${b.key}.label`) }}</p>
          </div>
          <TargetField :id="`ws-${b.key}-target`" v-model="form[b.key].target" :problem="problem(`${b.key}.target`)" />
        </fieldset>
      </section>

      <section class="panel group" aria-labelledby="ws-contact">
        <h2 id="ws-contact">Contact</h2>
        <div class="field">
          <label for="ws-email">Contact email</label>
          <input id="ws-email" v-model="form.contactEmail" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" :aria-invalid="problem('contactEmail') ? 'true' : undefined">
          <p v-if="problem('contactEmail')" class="error">{{ problem("contactEmail") }}</p>
          <p class="hint">Shown on the contact page and in the footer. Search engines show it as the organisation's email.</p>
        </div>
        <div class="field">
          <label for="ws-cta">Words on the footer's button</label>
          <input id="ws-cta" v-model="form.contactButtonLabel" type="text" :maxlength="MAX_LABEL + 10" :aria-invalid="problem('contactButtonLabel') ? 'true' : undefined">
          <p v-if="problem('contactButtonLabel')" class="error">{{ problem("contactButtonLabel") }}</p>
          <p class="hint">{{ form.contactForm.enabled ? "It goes to the contact page while the contact form is on." : "It writes an email while the contact form is off." }}</p>
        </div>
      </section>

      <section class="panel group" aria-labelledby="ws-social">
        <h2 id="ws-social">Social links</h2>
        <p class="hint">Leave a network empty to hide it. Shown in the footer and on the contact page, and given to search engines as the organisation's profiles.</p>
        <div v-for="s in SOCIALS" :key="s.id" class="field">
          <label :for="`ws-social-${s.id}`">{{ s.label }}</label>
          <input
            :id="`ws-social-${s.id}`" v-model="form.social[s.id]" type="text" inputmode="url" autocapitalize="off" spellcheck="false"
            :placeholder="s.example" :aria-invalid="problem(`social.${s.id}`) ? 'true' : undefined"
          >
          <p v-if="problem(`social.${s.id}`)" class="error">{{ problem(`social.${s.id}`) }}</p>
        </div>
      </section>

      <section class="panel group" aria-labelledby="ws-footer">
        <h2 id="ws-footer">Footer links</h2>
        <p class="hint">Up to {{ MAX_FOOTER_LINKS }} more links beside the footer's button, before the social links. The contact page's footer shows them too.</p>
        <p v-if="!form.footerLinks.length" class="hint">No footer links.</p>
        <fieldset v-for="(l, i) in form.footerLinks" :key="i" class="item">
          <legend>Link {{ i + 1 }}</legend>
          <div class="field">
            <label :for="`ws-link-${i}-label`">Words on the link</label>
            <input :id="`ws-link-${i}-label`" v-model="l.label" type="text" :maxlength="MAX_LABEL + 10" :aria-invalid="problem(`footerLinks.${i}.label`) ? 'true' : undefined">
            <p v-if="problem(`footerLinks.${i}.label`)" class="error">{{ problem(`footerLinks.${i}.label`) }}</p>
          </div>
          <TargetField :id="`ws-link-${i}-url`" v-model="l.url" :problem="problem(`footerLinks.${i}.url`)" />
          <button class="link danger" type="button" @click="removeLink(i)">Remove link {{ i + 1 }}</button>
        </fieldset>
        <button v-if="form.footerLinks.length < MAX_FOOTER_LINKS" class="button small outline add" type="button" @click="addLink">Add a link</button>
      </section>

      <ContactFormFields :cf="form.contactForm" :problem="problem" />

      <section class="preview" aria-labelledby="ws-preview">
        <h2 id="ws-preview">How it looks</h2>
        <div class="panel shots">
          <p class="hint">Header and top of the page</p>
          <div class="row">
            <span class="pv pv-primary">{{ form.headerButton.label || "…" }}</span>
          </div>
          <div class="row">
            <span class="pv pv-primary">{{ form.heroPrimary.label || "…" }}</span>
            <span class="pv pv-outline">{{ form.heroSecondary.label || "…" }}</span>
          </div>
          <p class="hint">Footer</p>
          <div class="row forest">
            <span class="pv pv-paper">{{ form.contactButtonLabel || "…" }}</span>
            <span v-if="form.contactForm.enabled" class="pv-link">{{ form.contactEmail }}</span>
            <span v-for="(l, i) in preview.links" :key="i" class="pv-link">{{ l.label }}</span>
          </div>
          <p class="hint">Contact page (subvators.org/contact)</p>
          <div v-if="form.contactForm.enabled" class="pv-form">
            <strong>{{ form.contactForm.heading || "…" }}</strong>
            <span v-if="form.contactForm.intro" class="pv-intro">{{ form.contactForm.intro }}</span>
            <div class="pv-grid">
              <span v-for="f in previewFields" :key="f.id" class="pv-field" :class="{ wide: f.id === 'type' || f.id === 'message' }">{{ f.label }}<em v-if="!f.required"> (optional)</em></span>
            </div>
            <div class="pv-end">
              <span class="pv-consent">☐ {{ form.contactForm.consent || "…" }}</span>
              <span class="pv pv-primary">{{ form.contactForm.submitLabel || "…" }}</span>
            </div>
          </div>
          <div v-else class="pv-form">
            <strong>Contact Subvators Hub</strong>
            <span class="pv-intro">Write to the team at {{ form.contactEmail || "…" }}.</span>
            <span class="pv pv-primary">{{ form.contactButtonLabel || "…" }}</span>
          </div>
        </div>
      </section>

      <p class="hint">{{ savedLine }}</p>
      <ErrorLine :error="stillWrong ?? failure" />
    </form>
  </QueryState>
</template>

<style scoped>
.live { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 8px 0 0; }
.web { display: grid; gap: var(--section-gap); }
.group { display: grid; gap: 14px; }
.group h2 { margin: 0; }
.group > .hint { margin-top: -6px; }
.item { display: grid; gap: 10px; margin: 0; padding: 14px 0 0; border: 0; border-top: 1px solid var(--line); min-width: 0; }
.item legend { float: left; width: 100%; padding: 0; font-weight: 600; font-size: 16px; }
.item legend + .hint { margin-top: -6px; }
.item .field { margin-top: 0; }
.field .error { font-size: 14px; margin: 0; }
.field .hint { margin: 0; }
.item .link.danger { justify-self: start; min-height: 44px; }
.add { justify-self: start; }
.note { display: grid; gap: 4px; margin: 0; }
.note .link { justify-self: start; min-height: 44px; }
.preview h2 { font-size: 15px; margin: 0 0 8px; color: var(--muted); font-weight: 600; font-family: var(--sans); }
.shots { display: grid; gap: 10px; }
.shots .row { gap: 8px; }
.shots .forest { background: var(--forest); border-radius: var(--radius); padding: 14px; }
.pv { display: inline-flex; align-items: center; min-height: 40px; padding: 8px 16px; border-radius: 999px; font-weight: 600; font-size: 14px; max-width: 100%; overflow-wrap: anywhere; }
.pv-primary { background: var(--forest); color: var(--white); }
.pv-outline { border: 1px solid var(--forest); color: var(--forest); }
.pv-paper { background: var(--paper); color: var(--forest); }
.pv-form { display: grid; gap: 8px; width: 100%; padding: 14px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--paper); color: var(--ink); font-size: 14px; }
.pv-form strong { font-size: 16px; }
.pv-intro { color: var(--muted); }
.pv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 6px; }
.pv-grid .wide { grid-column: 1 / -1; }
.pv-end { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.pv-field { display: block; padding: 8px 10px; border: 1px solid var(--muted); border-radius: 8px; background: var(--white); color: var(--ink); overflow-wrap: anywhere; }
.pv-field em { color: var(--muted); font-style: normal; }
.pv-consent { overflow-wrap: anywhere; }
.pv-form .pv { justify-self: start; }
.pv-link { color: var(--paper); text-decoration: underline; text-underline-offset: 3px; font-size: 14px; overflow-wrap: anywhere; }
</style>
