<script setup lang="ts">
// A short summary of the AI comments; the comments themselves sit beside their questions.
import { computed } from "vue";
import CommentIcon from "./CommentIcon.vue";
import { useEditor } from "./state.js";

const ed = useEditor();
const open = computed(() => ed.st.notes.filter((n) => !n.resolved).length);
const done = computed(() => ed.st.notes.length - open.value);

function first(): void {
  const c = document.querySelector(".editor .crow.has");
  if (!c) return;
  const strip = c.querySelector<HTMLButtonElement>(".cstrip");
  if (strip?.getAttribute("aria-expanded") === "false") strip.click();
  c.scrollIntoView({ block: "center", behavior: "smooth" });
}
function resolveAll(): void { for (const n of ed.st.notes) n.resolved = true; }
</script>

<template>
  <div v-if="ed.st.notes.length" class="cbar" role="status">
    <CommentIcon />
    <span class="ctxt">{{ open ? `AI left ${open} comment${open === 1 ? "" : "s"} on this draft, beside the questions they're about.` : "All AI comments resolved." }}</span>
    <button v-if="open" type="button" class="link" @click="first">Go to the first</button>
    <button v-if="done" type="button" class="link" @click="ed.st.showResolved = !ed.st.showResolved">{{ ed.st.showResolved ? "Hide" : "Show" }} resolved ({{ done }})</button>
    <button v-if="open > 1" type="button" class="link" @click="resolveAll">Resolve all</button>
  </div>
</template>
