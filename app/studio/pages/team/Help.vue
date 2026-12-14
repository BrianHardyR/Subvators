<script setup lang="ts">
// Help: every how-to guide, grouped by area, to read in one place, and replaying the first-visit tours.
import { useRouter } from "vue-router";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { resetTours } from "@/lib/tour.js";
import { GUIDES, type Guide } from "@/studio/help/guide.js";

usePage({ title: "Help", back: { to: { name: "team" }, label: "Team" } });
const router = useRouter();
const AREAS: Guide["area"][] = ["Getting started", "Forms", "Insights", "Team"];
const groups = AREAS.map((area) => ({ area, guides: GUIDES.filter((g) => g.area === area).sort((a, b) => a.title.localeCompare(b.title)) })).filter((g) => g.guides.length);

function replay(): void {
  resetTours();
  void router.push({ name: "home" });
}
</script>

<template>
  <PageIntro title="Help" lead="Every how-to guide in one place, to read through. On each page, “How this works” walks you through that page without leaving it." />
  <SectionList v-for="g in groups" :key="g.area" :heading="g.area">
    <ListRow v-for="guide in g.guides" :key="guide.id" :title="guide.title" icon="book" :sub="guide.when" :to="{ name: 'guide', params: { guide: guide.id } }" />
  </SectionList>
  <SectionList heading="Tours">
    <ListRow title="Replay the tours" icon="play" sub="Show the short walkthroughs again, starting from Home" @click="replay" />
  </SectionList>
</template>
