<script setup lang="ts">
// Where a website button or link goes: a page of the website (the contact page), a section of the homepage,
// an email, a phone number or a web address. The value is one string, as stored: "/contact", "#ledger",
// "mailto:hello@example.org", "tel:+254…" or "https://…".
import { computed } from "vue";
import { PAGES, SECTIONS } from "@shared/web-settings.js";

const props = defineProps<{ id: string; modelValue: string; problem?: string | null }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

type Kind = "email" | "phone" | "web";
const PREFIX: Record<Kind, string> = { email: "mailto:", phone: "tel:", web: "" };
const kind = computed<Kind | null>(() => {
  const v = props.modelValue;
  if (v.startsWith("#") || (v.startsWith("/") && !v.startsWith("//"))) return null;
  if (/^mailto:/i.test(v)) return "email";
  if (/^tel:/i.test(v)) return "phone";
  return "web";
});
const choice = computed(() => kind.value ?? props.modelValue);
const address = computed(() => (kind.value ? props.modelValue.slice(PREFIX[kind.value].length) : ""));

function choose(value: string): void {
  if (value.startsWith("#") || value.startsWith("/")) emit("update:modelValue", value);
  else emit("update:modelValue", value === "web" ? "https://" : PREFIX[value as Kind]);
}
const type = (v: string): void => { if (kind.value) emit("update:modelValue", PREFIX[kind.value] + v.trim()); };
const placeholder = computed(() => (kind.value === "email" ? "hello@example.org" : kind.value === "phone" ? "+254700000000" : "https://example.org/"));
</script>

<template>
  <div class="target">
    <label :for="id">Goes to</label>
    <select :id="id" :value="choice" @change="choose(($event.target as HTMLSelectElement).value)">
      <optgroup label="A page of the website">
        <option v-for="p in PAGES" :key="p.path" :value="p.path">{{ p.label }}</option>
      </optgroup>
      <optgroup label="A part of the homepage">
        <option v-for="s in SECTIONS" :key="s.id" :value="'#' + s.id">{{ s.label }}</option>
      </optgroup>
      <optgroup label="Somewhere else">
        <option value="web">A web address</option>
        <option value="email">Send an email</option>
        <option value="phone">Call a phone number</option>
      </optgroup>
    </select>
    <template v-if="kind">
      <label class="sr-only" :for="id + '-address'">{{ kind === "email" ? "Email address" : kind === "phone" ? "Phone number" : "Web address" }}</label>
      <input
        :id="id + '-address'" :value="address" :type="kind === 'email' ? 'email' : 'text'"
        :inputmode="kind === 'phone' ? 'tel' : kind === 'web' ? 'url' : 'email'" :placeholder="placeholder"
        autocapitalize="off" spellcheck="false" :aria-invalid="problem ? 'true' : undefined" :aria-describedby="problem ? id + '-problem' : undefined"
        @input="type(($event.target as HTMLInputElement).value)"
      >
    </template>
    <p v-if="problem" :id="id + '-problem'" class="error">{{ problem }}</p>
  </div>
</template>

<style scoped>
.target { display: grid; gap: 6px; }
.target .error { margin: 0; font-size: 14px; }
</style>
