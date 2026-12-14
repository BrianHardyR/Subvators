<script setup lang="ts">
// "Other" answers grouped into AI themes, inside their question's card: the themes as bars (tap one to
// filter every chart), the breakdown when one is chosen, and what each theme means.
import { computed, ref } from "vue";
import type { Dashboard, Entry } from "../engine.js";
import type { Key } from "../labels.js";
import { useWidth } from "../width.js";
import { themesAnchor } from "../theme-run.js";
import BarsView from "../views/BarsView.vue";
import Crosstab from "./Crosstab.vue";
import ThemeNotes from "./ThemeNotes.vue";
import Scope from "./Scope.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const counts = computed(() => (props.dash.tick.value, props.dash.counts(props.entry)));
const picked = computed<readonly Key[]>(() => (props.dash.tick.value, [...props.dash.selected(props.entry)]));
const label = (k: Key): string => props.entry.labels[k] ?? String(k);
const el = ref<HTMLElement | null>(null);
const width = useWidth(el);
</script>

<template>
  <section v-if="entry.themes" :id="themesAnchor(entry.themes.key)" class="themeblock" :class="{ filtering: picked.length > 0 }" :data-entry="entry.id">
    <header>
      <h4>“Other” answers, grouped by AI</h4>
      <Scope :dash="dash" :entry="entry" :base="counts.base" extra="those who wrote one" />
    </header>
    <div ref="el">
      <BarsView :groups="counts.groups" :base="counts.base" :picked="picked" :label="label" :width="width" @pick="(k) => dash.toggle(entry, k)" />
    </div>
    <button v-if="picked.length" type="button" class="button outline small reset" @click="dash.clear(entry)">Clear this filter</button>
    <Crosstab :dash="dash" :entry="entry" />
    <ThemeNotes :dash="dash" :group="entry.themes" />
  </section>
</template>
