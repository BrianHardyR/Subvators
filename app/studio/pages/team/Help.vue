<script setup lang="ts">
// Help: every how-to guide, grouped by area, and replaying the tours.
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
  <PageIntro title="Help" lead="Short how-to guides for each part of Studio. Each section also has its own “How this works” link." />
  <SectionList v-for="g in groups" :key="g.area" :heading="g.area">
    <ListRow v-for="guide in g.guides" :key="guide.id" :title="guide.title" :sub="guide.when" :to="{ name: 'guide', params: { guide: guide.id } }" />
  </SectionList>
  <SectionList heading="Tours">
    <ListRow title="Replay the tours" sub="Show the short walkthroughs again, starting from Home" @click="replay" />
  </SectionList>
</template>
