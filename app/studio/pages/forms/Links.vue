<script setup lang="ts">
// Links: the main link and a tracked link for each place the form is shared, with opens and answers.
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { useFormFromRoute } from "@/studio/components/forms/form.js";
import { MAIN, linkNumbers, useLinks } from "@/studio/components/forms/links.js";
import { usePage } from "@/studio/page.js";

const { id, form, live } = useFormFromRoute();
const links = useLinks(id);
usePage(() => ({
  title: "Links",
  back: { to: { name: "form", params: { form: id.value } }, label: form.value?.title ?? "Form" },
  action: live.value ? { label: "New link", to: { name: "form-link-new", params: { form: id.value } } } : null,
}));
</script>

<template>
  <PageIntro title="Links" lead="A link for each place you share the form, to see where answers come from. Opens count each phone once, and no one is identified." tour="links" />
  <QueryState :loading="links.isPending.value" :error="links.error.value" label="Loading links…" @retry="links.refetch()">
    <template v-if="links.data.value">
      <SectionList data-tour="links-main">
        <ListRow title="Main link" icon="link" :sub="`${linkNumbers(links.data.value.main)} · answers through no tracked link`" :to="{ name: 'form-link', params: { form: id, link: MAIN } }" />
      </SectionList>
      <SectionList v-if="links.data.value.links.length" heading="Tracked links" data-tour="links-tracked">
        <ListRow v-for="l in links.data.value.links" :key="l.id" :title="l.name" icon="link" :tone="l.active ? 'forest' : undefined" :sub="linkNumbers(l)"
          :tag="l.active ? undefined : 'Stopped'" :tag-off="!l.active" :to="{ name: 'form-link', params: { form: id, link: l.id } }" />
      </SectionList>
      <p v-else class="hint">{{ live ? "No tracked links yet. Choose New link and name it after the place you'll share it, such as a radio station or a WhatsApp group." : "Links can be made while the form is live." }}</p>
    </template>
  </QueryState>
</template>
