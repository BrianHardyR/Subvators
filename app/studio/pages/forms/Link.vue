<script setup lang="ts">
// One link: its QR code and address to share, its numbers, and renaming or stopping it.
import { computed, ref } from "vue";
import EmptyState from "@/studio/components/EmptyState.vue";
import { useRoute } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { MAIN, linkNumbers, useLinks } from "@/studio/components/forms/links.js";
import { usePage } from "@/studio/page.js";
import { postJson } from "@/lib/api.js";
import { confirmDialog, promptDialog } from "@/lib/dialog.js";
import { ago, formLink } from "@/lib/format.js";
import { queryClient } from "@/lib/query.js";
import { openShare, qrSvg } from "@/lib/share.js";

const route = useRoute();
const { id, form } = useFormFromRoute();
const links = useLinks(id);
const code = computed(() => String(route.params.link ?? ""));
const isMain = computed(() => code.value === MAIN);
const link = computed(() => (isMain.value ? null : links.data.value?.links.find((l) => l.id === code.value)));
const name = computed(() => (isMain.value ? "Main link" : link.value?.name ?? "Link"));
const url = computed(() => formLink(id.value, isMain.value ? undefined : code.value));
const numbers = computed(() => (isMain.value ? links.data.value?.main : link.value));
const missing = computed(() => Boolean(links.data.value) && !isMain.value && !link.value);
usePage(() => ({ title: name.value, back: { to: { name: "form-links", params: { form: id.value } }, label: "Links" } }));

const qr = computed(() => qrSvg(url.value));
const note = computed(() =>
  isMain.value ? "Answers through this link count under the main link."
  : link.value?.personal ? `A personal link: answers through it count as ${name.value.toLowerCase()}.`
  : `Print it on posters or show it on a screen; answers through it count under “${name.value}”.`);
const share = (): Promise<void> => openShare({
  title: name.value, url: url.value, note: note.value,
  file: id.value + (isMain.value ? "" : `-${code.value}`), label: (form.value?.title ?? "") + (isMain.value ? "" : ` · ${name.value}`), shareTitle: form.value?.title ?? name.value,
});

const copied = ref(false);
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(url.value);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2000);
  } catch {
    await promptDialog({ title: "Copy the link", body: "Copy this link and share it.", fields: [{ label: "Link", value: url.value }], ok: "Done", cancel: null });
  }
}

const busy = ref("");
const problem = ref<unknown>(null);
async function change(label: string, body: Record<string, unknown>): Promise<void> {
  busy.value = label;
  problem.value = null;
  try { await postJson("/api/forms/links", { form: id.value, id: code.value, ...body }); await queryClient.invalidateQueries(); }
  catch (err) { problem.value = err; } finally { busy.value = ""; }
}
async function rename(): Promise<void> {
  const v = await promptDialog({ title: "Rename the link", fields: [{ label: "Where it's shared", value: link.value?.name ?? "" }], ok: "Rename" });
  if (v?.[0]) await change("rename", { name: v[0] });
}
async function toggle(): Promise<void> {
  const l = link.value;
  if (!l) return;
  if (l.active && !(await confirmDialog({ title: `Stop “${l.name}”?`, body: "The link still opens the form, but new answers from it count under the main link. You can restart it later.", ok: "Stop link" }))) return;
  await change("toggle", { active: !l.active });
}
</script>

<template>
  <QueryState :loading="links.isPending.value" :error="links.error.value" label="Loading the link…" @retry="links.refetch()">
    <EmptyState v-if="missing" icon="link" title="This link wasn't found" body="It may have been deleted." />
    <template v-else>
      <PageIntro :title="name" :lead="[numbers ? linkNumbers(numbers) : '', link ? `made ${ago(link.created)}` : ''].filter(Boolean).join(' · ')" tour="link">
        <span v-if="link && !link.active" class="tag off">Stopped: its answers count under the main link</span>
      </PageIntro>
      <!-- eslint-disable-next-line vue/no-v-html -- the QR is drawn from the link address, which is escaped -->
      <div class="qr" v-html="qr" />
      <p class="url">{{ url.replace(/^https?:\/\//, "") }}</p>
      <div class="actions-row center" data-tour="link-actions">
        <button class="button" type="button" @click="share">Share or save the QR…</button>
        <button class="button outline" type="button" @click="copy">{{ copied ? "Copied" : "Copy link" }}</button>
      </div>
      <ErrorLine :error="problem" />
      <SectionList v-if="link && !link.personal" heading="Manage" data-tour="link-manage">
        <ListRow title="Rename" icon="edit" :sub="busy === 'rename' ? 'Renaming…' : 'The name the dashboard shows'" @click="rename" />
        <ListRow :title="link.active ? 'Stop this link' : 'Restart this link'" :icon="link.active ? 'stop' : 'play'" :sub="busy === 'toggle' ? 'Saving…' : link.active ? 'It still opens the form; its answers then count under the main link' : 'Its answers count under its own name again'" @click="toggle" />
      </SectionList>
      <p v-else-if="link?.personal" class="hint">A personal link is made for whoever shares it, and keeps their name.</p>
    </template>
  </QueryState>
</template>

<style scoped>
.qr { justify-self: center; width: min(240px, 100%); aspect-ratio: 1; padding: 10px; background: #fff; border: 1px solid var(--line); border-radius: 12px; }
.qr :deep(svg) { display: block; width: 100%; height: 100%; }
.url { margin: 0; text-align: center; font-weight: 600; color: var(--burgundy); overflow-wrap: anywhere; }
.center { justify-content: center; }
.tag { justify-self: start; margin-top: 4px; }
</style>
